ymaps.ready(init);

let myMap;
let userCoords = null;
let objectManager;
let currentRoute;
let currentReviewPoi = null;
let geoWatchId = null;

function init() {
    myMap = new ymaps.Map('map', {
        center: [56.838011, 60.597465],
        zoom: 13,
        controls: ['zoomControl', 'typeSelector']
    });

    myMap.options.set({
        avoidPOISearch: true,
        yandexMapDisablePoiInteractivity: true
    });

    const searchControl = new ymaps.control.SearchControl({
        options: {
            float: 'left',
            floatIndex: 100,
            provider: 'yandex#search',
            noPlacemark: true,
            noPopup: true,
            noSuggestPanel: true,
            position: { top: 70, left: 10 }
        }
    });
    myMap.controls.add(searchControl);

    objectManager = new ymaps.ObjectManager({
        clusterize: true,
        gridSize: 64
    });

    objectManager.objects.options.set({
        iconLayout: 'default#imageWithContent',
        iconImageHref: '',
        iconImageSize: [32, 32],
        iconImageOffset: [-16, -16],
        iconContentLayout: ymaps.templateLayoutFactory.createClass(
            '<div style="width:32px;height:32px;border-radius:50%;background:{{ properties.iconColor }};display:flex;align-items:center;justify-content:center;color:white;font-size:16px;border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.3);">{{ properties.iconEmoji }}</div>'
        ),
        balloonContentLayout: ymaps.templateLayoutFactory.createClass(
            '<div class="popup-content">' +
                '<h3>{{ properties.name }}</h3>' +
                '<p><b>Адрес:</b> {{ properties.address }}</p>' +
                '<p><b>Часы работы:</b> {{ properties.hours }}</p>' +
                '<p><b>Телефон:</b> {{ properties.phone }}</p>' +
                '<p><b>Статус:</b> {{ properties.statusText }}</p>' +
                '<p class="distance">{{ properties.distanceText }}</p>' +
                '<span class="route-btn" data-coords="{{ properties.coords }}" data-name="{{ properties.name }}" data-type="{{ properties.type }}">Проложить маршрут</span>' +
                '<span class="reviews-btn" data-poi-id="{{ properties.poiId }}" data-name="{{ properties.name }}" data-type="{{ properties.type }}">Отзывы</span>' +
            '</div>'
        )
    });

    myMap.geoObjects.add(objectManager);
    loadBanksAndATMs();

    document.getElementById('locateBtn').addEventListener('click', locateUser);
    document.getElementById('typeFilter').addEventListener('change', applyFilters);
    document.getElementById('statusFilter').addEventListener('change', applyFilters);

    document.addEventListener('mousedown', function (e) {
        const routeBtn = e.target.closest('.route-btn');
        if (routeBtn) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            buildRoute(
                routeBtn.getAttribute('data-coords'),
                routeBtn.getAttribute('data-name'),
                routeBtn.getAttribute('data-type')
            );
            return;
        }
        const reviewsBtn = e.target.closest('.reviews-btn');
        if (reviewsBtn) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            openReviewsModal(
                reviewsBtn.getAttribute('data-poi-id'),
                reviewsBtn.getAttribute('data-name'),
                reviewsBtn.getAttribute('data-type')
            );
        }
    }, true);

    document.getElementById('historyBtn').addEventListener('click', () => {
        if (!getToken()) {
            alert('Войдите в аккаунт, чтобы видеть историю маршрутов');
            window.location.href = 'login.html';
            return;
        }
        loadHistory();
        document.getElementById('historyModal').style.display = 'flex';
    });

    document.getElementById('closeHistory').addEventListener('click', () => {
        document.getElementById('historyModal').style.display = 'none';
    });

    document.getElementById('closeReviews').addEventListener('click', () => {
        document.getElementById('reviewsModal').style.display = 'none';
    });

    document.getElementById('submitReview').addEventListener('click', submitReview);

    locateUser();
}

function normalizeCoords(coords) {
    let [lat, lon] = coords;
    if (Math.abs(lat) > 90) [lat, lon] = [lon, lat];
    if (lat > 58 && lat < 62 && lon > 54 && lon < 58) [lat, lon] = [lon, lat];
    return [lat, lon];
}

function isValidCoords(coords) {
    const [lat, lon] = coords;
    return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

function loadBanksAndATMs() {
    const bounds = [[56.5, 60.0], [57.0, 61.0]];
    Promise.all([
        ymaps.search('Банк', { boundedBy: bounds, results: 50 }),
        ymaps.search('Банкомат', { boundedBy: bounds, results: 50 })
    ]).then(responses => {
        processSearchResults(responses);
    }).catch(err => {
        console.error('Ошибка загрузки:', err);
        alert('Не удалось загрузить данные. Проверьте ключ API и интернет.');
    });
}

function processSearchResults(responses) {
    const features = [];
    responses.forEach((response, idx) => {
        response.geoObjects.each(geoObject => {
            const coords = normalizeCoords(geoObject.geometry.getCoordinates());
            const props = geoObject.properties;
            const meta = props.get('CompanyMetaData', {});
            const type = idx === 0 ? 'office' : 'atm';
            const name = props.get('name', 'Без названия');
            const address = props.get('description', '') || props.get('text', '');
            const hours = meta.Hours || { text: 'Не указано' };
            const phone = meta.Phones?.[0]?.formatted || 'Не указан';
            const poiId = `${type}-${coords[0].toFixed(6)},${coords[1].toFixed(6)}`;

            features.push({
                type: 'Feature',
                id: poiId,
                geometry: { type: 'Point', coordinates: coords },
                properties: {
                    type, name, address,
                    hours: hours.text || 'Не указано',
                    phone,
                    status: 'works',
                    statusText: 'Работает',
                    distanceText: '',
                    coords: coords.join(','),
                    poiId,
                    iconColor: type === 'office' ? '#2c5f8a' : '#2e7d32',
                    iconEmoji: type === 'office' ? '🏦' : '💳'
                }
            });
        });
    });

    objectManager.removeAll();
    if (features.length) {
        objectManager.add({ type: 'FeatureCollection', features });
    }
    if (userCoords) updateDistancesAndRoutes();
}

function applyFilters() {
    const type = document.getElementById('typeFilter').value;
    const status = document.getElementById('statusFilter').value;
    objectManager.setFilter(obj => {
        if (type !== 'all' && obj.properties.type !== type) return false;
        if (status !== 'all' && obj.properties.status !== status) return false;
        return true;
    });
}

function locateUser() {
    if (geoWatchId !== null) {
        navigator.geolocation.clearWatch(geoWatchId);
        geoWatchId = null;
    }

    if (navigator.geolocation) {
        let bestPos = null;
        geoWatchId = navigator.geolocation.watchPosition(
            pos => {
                const coords = normalizeCoords([pos.coords.latitude, pos.coords.longitude]);
                if (!isValidCoords(coords)) return;
                if (!bestPos || pos.coords.accuracy < bestPos.coords.accuracy) {
                    bestPos = pos;
                    userCoords = coords;
                    setUserMarker(coords, pos.coords.accuracy);
                    updateDistancesAndRoutes();
                }
            },
            err => {
                console.warn('Ошибка GPS:', err.message);
                if (geoWatchId !== null) {
                    navigator.geolocation.clearWatch(geoWatchId);
                    geoWatchId = null;
                }
                if (err.code === err.PERMISSION_DENIED) {
                    locateByYandex();
                } else {
                    locateByYandex();
                }
            },
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );

        setTimeout(() => {
            if (geoWatchId !== null) {
                navigator.geolocation.clearWatch(geoWatchId);
                geoWatchId = null;
            }
            if (!userCoords) locateByYandex();
        }, 8000);
    } else {
        locateByYandex();
    }
}

function locateByYandex() {
    ymaps.geolocation.get({
        provider: 'yandex',
        mapStateAutoApply: false
    }).then(result => {
        const geoObject = result.geoObjects.get(0);
        const coords = normalizeCoords(geoObject.geometry.getCoordinates());
        userCoords = coords;
        setUserMarker(coords);
        updateDistancesAndRoutes();
    }).catch(() => {
        ymaps.geolocation.get({ provider: 'auto', mapStateAutoApply: false })
            .then(result => {
                const geoObject = result.geoObjects.get(0);
                const coords = normalizeCoords(geoObject.geometry.getCoordinates());
                userCoords = coords;
                setUserMarker(coords);
                updateDistancesAndRoutes();
            })
            .catch(err => {
                console.error('Ошибка геолокации:', err);
                alert('Не удалось определить местоположение. Разрешите доступ к геоданным в браузере.');
            });
    });
}

function setUserMarker(coords, accuracy) {
    if (window.userMarker) myMap.geoObjects.remove(window.userMarker);
    if (window.accuracyCircle) myMap.geoObjects.remove(window.accuracyCircle);

    window.userMarker = new ymaps.Placemark(coords, {
        balloonContent: 'Вы здесь' + (accuracy ? `<br>Точность: ±${Math.round(accuracy)} м` : '')
    }, {
        preset: 'islands#blueCircleDotIcon',
        iconColor: '#1e88e5'
    });
    myMap.geoObjects.add(window.userMarker);

    if (accuracy && accuracy < 500) {
        window.accuracyCircle = new ymaps.Circle([coords, accuracy], {}, {
            fillColor: 'rgba(30, 136, 229, 0.15)',
            strokeColor: 'rgba(30, 136, 229, 0.4)',
            strokeWidth: 1
        });
        myMap.geoObjects.add(window.accuracyCircle);
    }

    myMap.setCenter(coords, 14, { duration: 300 });
}

function updateDistancesAndRoutes() {
    if (!userCoords) return;
    const objects = objectManager.objects;
    if (!objects) return;
    for (const id in objects) {
        const obj = objects[id];
        if (!obj.geometry?.coordinates) continue;
        const dist = ymaps.coordSystem.geo.getDistance(userCoords, obj.geometry.coordinates);
        const distText = dist < 1000 ? `${Math.round(dist)} м` : `${(dist / 1000).toFixed(1)} км`;
        obj.properties.distanceText = `Расстояние: ${distText}`;
        objectManager.objects.set(id, obj);
    }
}

function buildRoute(destCoordsStr, targetName, targetType) {
    if (!userCoords) {
        alert('Сначала определите ваше местоположение (кнопка 📍)');
        return;
    }

    const destCoords = destCoordsStr.split(',').map(Number);
    if (destCoords.length !== 2) return;

    if (currentRoute) myMap.geoObjects.remove(currentRoute);

    currentRoute = new ymaps.multiRouter.MultiRoute(
        { referencePoints: [userCoords, destCoords], params: { routingMode: 'auto' } },
        { boundsAutoApply: false, wayPointVisible: true, pinVisible: true }
    );
    myMap.geoObjects.add(currentRoute);

    if (getToken()) {
        saveRouteToHistory(destCoords, targetName || '', targetType || '');
    }
}

async function saveRouteToHistory(targetCoords, targetName, targetType) {
    if (!userCoords || !getToken()) return;
    try {
        await apiFetch('/api/history', {
            method: 'POST',
            body: JSON.stringify({
                userCoords,
                targetCoords,
                targetName,
                targetType
            })
        });
    } catch (err) {
        console.error('Ошибка сохранения истории:', err);
    }
}

async function loadHistory() {
    const list = document.getElementById('historyList');
    try {
        const data = await apiFetch('/api/history');
        list.innerHTML = '';
        if (!data.length) {
            list.innerHTML = '<li class="empty-msg">Пока нет записей</li>';
            return;
        }
        for (const item of data) {
            const li = document.createElement('li');
            li.className = 'history-item';
            const [userAddress, targetAddress] = await Promise.all([
                getAddress(item.user_lat, item.user_lon),
                getAddress(item.target_lat, item.target_lon)
            ]);
            li.innerHTML = `
                <strong>${item.target_name || 'Без названия'}</strong>
                <div>Откуда: ${userAddress}</div>
                <div>Куда: ${targetAddress}</div>
                <small>${new Date(item.created_at).toLocaleString('ru-RU')}</small>
                <button class="btn-sm btn-secondary rebuild-btn" data-target="${item.target_lat},${item.target_lon}" data-name="${item.target_name || ''}" data-type="${item.target_type || ''}">Повторить маршрут</button>
            `;
            li.querySelector('.rebuild-btn').addEventListener('click', (e) => {
                const btn = e.target;
                buildRoute(btn.dataset.target, btn.dataset.name, btn.dataset.type);
                document.getElementById('historyModal').style.display = 'none';
            });
            list.appendChild(li);
        }
    } catch (err) {
        list.innerHTML = `<li class="empty-msg error">${err.message}</li>`;
    }
}

async function getAddress(lat, lon) {
    try {
        const result = await ymaps.geocode([lat, lon], { results: 1 });
        const firstGeoObject = result.geoObjects.get(0);
        if (firstGeoObject) return firstGeoObject.getAddressLine();
    } catch (e) {
        console.warn('Не удалось получить адрес', e);
    }
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

async function openReviewsModal(poiId, poiName, poiType) {
    currentReviewPoi = { poiId, poiName, poiType };
    document.getElementById('reviewsModalTitle').textContent = `Отзывы: ${poiName}`;
    document.getElementById('reviewsModal').style.display = 'flex';

    const isLoggedIn = !!getToken();
    document.getElementById('reviewFormWrap').classList.toggle('hidden', !isLoggedIn);
    document.getElementById('reviewLoginHint').classList.toggle('hidden', isLoggedIn);

    await loadReviewsForPoi(poiId);
}

async function loadReviewsForPoi(poiId) {
    const list = document.getElementById('reviewsList');
    try {
        const reviews = await apiFetch(`/api/reviews/${encodeURIComponent(poiId)}`);
        if (!reviews.length) {
            list.innerHTML = '<p class="empty-msg">Отзывов пока нет. Будьте первым!</p>';
            return;
        }
        list.innerHTML = reviews.map(r => `
            <div class="review-item">
                <div class="review-header">
                    <strong>${r.user_name || 'Пользователь'}</strong>
                    <span class="review-stars">${'★'.repeat(r.rating)}</span>
                </div>
                <p>${escapeHtml(r.comment)}</p>
                <small>${new Date(r.created_at).toLocaleString('ru-RU')}</small>
            </div>
        `).join('');
    } catch (err) {
        list.innerHTML = `<p class="empty-msg error">${err.message}</p>`;
    }
}

async function submitReview() {
    if (!currentReviewPoi || !getToken()) return;
    const comment = document.getElementById('reviewText').value.trim();
    if (!comment) {
        alert('Введите текст отзыва');
        return;
    }
    try {
        await apiFetch('/api/reviews', {
            method: 'POST',
            body: JSON.stringify({
                poiId: currentReviewPoi.poiId,
                poiName: currentReviewPoi.poiName,
                poiType: currentReviewPoi.poiType,
                rating: Number(document.getElementById('reviewRating').value),
                comment
            })
        });
        document.getElementById('reviewText').value = '';
        await loadReviewsForPoi(currentReviewPoi.poiId);
    } catch (err) {
        alert(err.message);
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
