import L from 'leaflet';

import Contextmenu from '~/lib/contextmenu';
import './style.css';

const ROUTING_URLS = {
    driving: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    cycling: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
    walking: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
};

function formatCoordinate(latlng) {
    return `${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)}`;
}

function formatDistance(meters) {
    if (meters >= 1000) {
        return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
    }
    return `${Math.round(meters)} m`;
}

function formatDuration(seconds) {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) {
        return `${minutes} min`;
    }
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const RoutePlanner = L.Control.extend({
    options: {
        position: 'topleft',
    },

    initialize: function (options) {
        L.Control.prototype.initialize.call(this, options);
        this._profile = 'driving';
        this._routeLayer = L.geoJSON(null, {
            style: {color: '#1a73e8', weight: 6, opacity: 0.9},
        });
        this._markers = L.layerGroup();
    },

    onAdd: function (map) {
        this._map = map;
        this._container = L.DomUtil.create('section', 'route-planner');
        this._container.innerHTML = `
            <header class="route-planner-header">
                <h2>Directions</h2>
                <button type="button" class="route-planner-close" aria-label="Close directions">×</button>
            </header>
            <div class="route-planner-points">
                <div class="route-planner-point route-planner-point-from">
                    <span class="route-planner-point-icon">A</span>
                    <button type="button" class="route-planner-place" data-point="from">Choose a starting point</button>
                </div>
                <div class="route-planner-point route-planner-point-to">
                    <span class="route-planner-point-icon">B</span>
                    <button type="button" class="route-planner-place" data-point="to">Choose a destination</button>
                </div>
            </div>
            <label class="route-planner-mode">
                Mode
                <select class="route-planner-profile" aria-label="Mode of transportation">
                    <option value="driving">Car</option>
                    <option value="cycling">Bike</option>
                    <option value="walking">Foot</option>
                </select>
            </label>
            <div class="route-planner-actions">
                <button type="button" class="route-planner-swap" title="Swap start and destination">⇅ Swap</button>
                <button type="button" class="route-planner-clear">Clear</button>
            </div>
            <p class="route-planner-status">Right-click a point on the map to set the route.</p>
        `;
        this._status = this._container.querySelector('.route-planner-status');
        this._fromButton = this._container.querySelector('[data-point="from"]');
        this._toButton = this._container.querySelector('[data-point="to"]');
        this._profileSelect = this._container.querySelector('.route-planner-profile');
        this._container.querySelector('.route-planner-close').addEventListener('click', this.hide.bind(this));
        this._container.querySelector('.route-planner-clear').addEventListener('click', this.clear.bind(this));
        this._container.querySelector('.route-planner-swap').addEventListener('click', this.swap.bind(this));
        this._fromButton.addEventListener('click', this.pickPoint.bind(this, 'from'));
        this._toButton.addEventListener('click', this.pickPoint.bind(this, 'to'));
        this._profileSelect.addEventListener('change', this.onProfileChange.bind(this));

        L.DomEvent.disableClickPropagation(this._container);
        L.DomEvent.disableScrollPropagation(this._container);
        map.on('contextmenu', this.onMapContextMenu, this);
        map.on('click', this.onMapClick, this);
        map.on('routeplanner:setpoint', this.onRoutePlannerPointSelect, this);
        map.addLayer(this._routeLayer);
        map.addLayer(this._markers);
        return this._container;
    },

    onRemove: function (map) {
        map.off('contextmenu', this.onMapContextMenu, this);
        map.off('click', this.onMapClick, this);
        map.off('routeplanner:setpoint', this.onRoutePlannerPointSelect, this);
        map.removeLayer(this._routeLayer);
        map.removeLayer(this._markers);
    },

    onMapContextMenu: function (e) {
        e.originalEvent._routePlannerHandled = true;
        new Contextmenu([
            {text: 'Route from', callback: () => this.setPoint('from', e.latlng)},
            {text: 'Route to', callback: () => this.setPoint('to', e.latlng)},
        ]).show(e);
    },

    onRoutePlannerPointSelect: function (e) {
        this.setPoint(e.point, e.latlng, e.label);
    },

    onProfileChange: function () {
        this._profile = this._profileSelect.value;
        if (this._from && this._to) {
            this.buildRoute();
        }
    },

    pickPoint: function (point) {
        this.show();
        this._pickingPoint = point;
        this._status.textContent = `Click the map to choose the ${
            point === 'from' ? 'starting point' : 'destination'
        }.`;
        this._map.getContainer().classList.add('route-planner-picking');
    },

    onMapClick: function (e) {
        if (this._pickingPoint) {
            this.setPoint(this._pickingPoint, e.latlng);
        }
    },

    setPoint: function (point, latlng, label = null) {
        this._pickingPoint = null;
        this._map.getContainer().classList.remove('route-planner-picking');
        this[`_${point}`] = L.latLng(latlng);
        this[`_${point}Label`] = label;
        this.show();
        this.updatePoints();
        this.updateMarkers();
        if (this._from && this._to) {
            this.buildRoute();
        } else {
            this._routeLayer.clearLayers();
            this._status.textContent = point === 'from' ? 'Now choose a destination.' : 'Now choose a starting point.';
        }
    },

    updatePoints: function () {
        this._fromButton.textContent = this._from
            ? this._fromLabel || formatCoordinate(this._from)
            : 'Choose a starting point';
        this._toButton.textContent = this._to ? this._toLabel || formatCoordinate(this._to) : 'Choose a destination';
    },

    updateMarkers: function () {
        this._markers.clearLayers();
        for (const [point, label] of [
            ['from', 'A'],
            ['to', 'B'],
        ]) {
            if (this[`_${point}`]) {
                this._markers.addLayer(
                    L.marker(this[`_${point}`], {
                        icon: L.divIcon({
                            className: `route-planner-marker route-planner-marker-${point}`,
                            html: label,
                            iconSize: [28, 28],
                            iconAnchor: [14, 14],
                        }),
                        interactive: false,
                    })
                );
            }
        }
    },

    buildRoute: async function () {
        this._routeLayer.clearLayers();
        this._status.textContent = 'Building route…';
        this._request?.abort();
        this._request = new AbortController();
        const from = this._from;
        const to = this._to;
        const profile = this._profile;
        const coordinates = `${from.lng},${from.lat};${to.lng},${to.lat}`;
        const url = `${ROUTING_URLS[profile]}/${coordinates}`;
        try {
            const response = await fetch(`${url}?overview=full&geometries=geojson`, {
                signal: this._request.signal,
            });
            if (!response.ok) {
                throw new Error(`Routing service returned ${response.status}`);
            }
            const data = await response.json();
            if (!data.routes?.length || this._from !== from || this._to !== to || this._profile !== profile) {
                throw new Error('No route found');
            }
            const route = data.routes[0];
            this._routeLayer.addData({type: 'Feature', geometry: route.geometry});
            this._status.textContent = `${formatDuration(route.duration)} · ${formatDistance(route.distance)}`;
            this._map.fitBounds(this._routeLayer.getBounds(), {padding: [40, 40], maxZoom: 15});
        } catch (error) {
            if (error.name !== 'AbortError') {
                this._status.textContent = 'Could not build a route. Try different points.';
            }
        }
    },

    swap: function () {
        if (!this._from && !this._to) {
            return;
        }
        [this._from, this._to] = [this._to, this._from];
        [this._fromLabel, this._toLabel] = [this._toLabel, this._fromLabel];
        this.updatePoints();
        this.updateMarkers();
        if (this._from && this._to) {
            this.buildRoute();
        }
    },

    clear: function () {
        this._request?.abort();
        this._from = null;
        this._to = null;
        this._fromLabel = null;
        this._toLabel = null;
        this._pickingPoint = null;
        this._map.getContainer().classList.remove('route-planner-picking');
        this._routeLayer.clearLayers();
        this._markers.clearLayers();
        this.updatePoints();
        this._status.textContent = 'Right-click a point on the map to set the route.';
    },

    show: function () {
        L.DomUtil.addClass(this._container, 'visible');
    },

    hide: function () {
        this._pickingPoint = null;
        this._map.getContainer().classList.remove('route-planner-picking');
        L.DomUtil.removeClass(this._container, 'visible');
    },
});

export {RoutePlanner};
