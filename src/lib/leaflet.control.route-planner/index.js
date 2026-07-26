import L from 'leaflet';

import Contextmenu from '~/lib/contextmenu';
import './style.css';

const ROUTING_URL = 'https://valhalla1.openstreetmap.de/route';
const PROFILES = {
    driving: 'auto',
    cycling: 'bicycle',
    motorcycle: 'motorcycle',
    walking: 'pedestrian',
};

function decodePolyline(shape) {
    const coordinates = [];
    let index = 0;
    let lat = 0;
    let lng = 0;

    while (index < shape.length) {
        let value = 0;
        let shift = 0;
        let byte;
        do {
            byte = shape.charCodeAt(index) - 63;
            index += 1;
            value |= (byte & 0x1f) << shift;
            shift += 5;
        } while (byte >= 0x20);
        lat += value & 1 ? ~(value >> 1) : value >> 1;

        value = 0;
        shift = 0;
        do {
            byte = shape.charCodeAt(index) - 63;
            index += 1;
            value |= (byte & 0x1f) << shift;
            shift += 5;
        } while (byte >= 0x20);
        lng += value & 1 ? ~(value >> 1) : value >> 1;
        coordinates.push([lng / 1e6, lat / 1e6]);
    }
    return coordinates;
}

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
        this._avoidTolls = false;
        this._avoidUnpaved = false;
        this._routeLayer = L.geoJSON(null, {
            style: {color: '#1a73e8', weight: 6, opacity: 0.9},
        });
        this._markers = L.layerGroup();
        this._viaPoints = [];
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
                    <option value="motorcycle">Motorcycle</option>
                    <option value="walking">Foot</option>
                </select>
            </label>
            <div class="route-planner-avoid-options">
                <label><input type="checkbox" class="route-planner-avoid-tolls"/> Avoid toll roads</label>
                <label><input type="checkbox" class="route-planner-avoid-unpaved"/> Avoid unpaved roads</label>
            </div>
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
        this._avoidTollsInput = this._container.querySelector('.route-planner-avoid-tolls');
        this._avoidUnpavedInput = this._container.querySelector('.route-planner-avoid-unpaved');
        this._container.querySelector('.route-planner-close').addEventListener('click', this.hide.bind(this));
        this._container.querySelector('.route-planner-clear').addEventListener('click', this.clear.bind(this));
        this._container.querySelector('.route-planner-swap').addEventListener('click', this.swap.bind(this));
        this._fromButton.addEventListener('click', this.pickPoint.bind(this, 'from'));
        this._toButton.addEventListener('click', this.pickPoint.bind(this, 'to'));
        this._profileSelect.addEventListener('change', this.onRoutingOptionsChange.bind(this));
        this._avoidTollsInput.addEventListener('change', this.onRoutingOptionsChange.bind(this));
        this._avoidUnpavedInput.addEventListener('change', this.onRoutingOptionsChange.bind(this));
        this.updateAvoidOptions();

        L.DomEvent.disableClickPropagation(this._container);
        L.DomEvent.disableScrollPropagation(this._container);
        map.on('contextmenu', this.onMapContextMenu, this);
        map.on('click', this.onMapClick, this);
        map.on('routeplanner:setpoint', this.onRoutePlannerPointSelect, this);
        this._routeLayer.on('mousedown', this.startViaPointDrag, this);
        map.addLayer(this._routeLayer);
        map.addLayer(this._markers);
        return this._container;
    },

    onRemove: function (map) {
        map.off('contextmenu', this.onMapContextMenu, this);
        map.off('click', this.onMapClick, this);
        map.off('routeplanner:setpoint', this.onRoutePlannerPointSelect, this);
        this._routeLayer.off('mousedown', this.startViaPointDrag, this);
        this.stopViaPointDrag();
        map.removeLayer(this._routeLayer);
        map.removeLayer(this._markers);
    },

    onMapContextMenu: function (e) {
        const originalEvent = e.originalEvent;
        setTimeout(() => {
            if (originalEvent._routePlannerHandled) {
                return;
            }
            originalEvent._routePlannerHandled = true;
            new Contextmenu([
                {text: 'Route from', callback: () => this.setPoint('from', e.latlng)},
                {text: 'Route to', callback: () => this.setPoint('to', e.latlng)},
            ]).show(e);
        }, 0);
    },

    onRoutePlannerPointSelect: function (e) {
        this.setPoint(e.point, e.latlng, e.label);
    },

    onRoutingOptionsChange: function () {
        this._profile = this._profileSelect.value;
        this._avoidTolls = this._avoidTollsInput.checked;
        this._avoidUnpaved = this._avoidUnpavedInput.checked;
        this.updateAvoidOptions();
        if (this._from && this._to) {
            this.buildRoute();
        }
    },

    updateAvoidOptions: function () {
        const available = this._profile === 'driving' || this._profile === 'motorcycle';
        this._avoidTollsInput.disabled = !available;
        this._avoidUnpavedInput.disabled = !available;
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
                const marker = L.marker(this[`_${point}`], {
                    draggable: true,
                    icon: L.divIcon({
                        className: `route-planner-marker route-planner-marker-${point}`,
                        html: label,
                        iconSize: [28, 28],
                        iconAnchor: [14, 14],
                    }),
                });
                marker.on('dragend', () => this.moveEndpoint(point, marker.getLatLng()));
                this._markers.addLayer(marker);
            }
        }
        this._viaPoints.forEach((latlng, index) => {
            const marker = L.marker(latlng, {
                draggable: true,
                icon: L.divIcon({
                    className: 'route-planner-marker route-planner-marker-via',
                    html: index + 1,
                    iconSize: [22, 22],
                    iconAnchor: [11, 11],
                }),
            });
            marker.on('dragend', () => this.moveViaPoint(index, marker.getLatLng()));
            marker.on('dblclick', (e) => this.removeViaPoint(index, e));
            this._markers.addLayer(marker);
        });
    },

    moveEndpoint: function (point, latlng) {
        this[`_${point}`] = L.latLng(latlng);
        this[`_${point}Label`] = null;
        this.updatePoints();
        this.buildRoute();
    },

    moveViaPoint: function (index, latlng) {
        this._viaPoints[index] = L.latLng(latlng);
        this.buildRoute();
    },

    removeViaPoint: function (index, e) {
        L.DomEvent.stopPropagation(e.originalEvent);
        this._viaPoints.splice(index, 1);
        this.updateMarkers();
        this.buildRoute();
    },

    startViaPointDrag: function (e) {
        if (!this._from || !this._to || this._viaPointDrag) {
            return;
        }
        L.DomEvent.stopPropagation(e.originalEvent);
        this._viaPointDrag = {
            dragged: false,
            startPoint: e.containerPoint,
            mapDraggingEnabled: this._map.dragging.enabled(),
            marker: L.marker(e.latlng, {
                icon: L.divIcon({
                    className: 'route-planner-marker route-planner-marker-via',
                    html: this._viaPoints.length + 1,
                    iconSize: [22, 22],
                    iconAnchor: [11, 11],
                }),
            }).addTo(this._markers),
        };
        this._map.dragging.disable();
        this._map.on('mousemove', this.dragViaPoint, this);
        this._map.once('mouseup', this.finishViaPointDrag, this);
    },

    dragViaPoint: function (e) {
        if (!this._viaPointDrag) {
            return;
        }
        if (this._viaPointDrag.startPoint.distanceTo(e.containerPoint) > 3) {
            this._viaPointDrag.dragged = true;
        }
        this._viaPointDrag.marker.setLatLng(e.latlng);
    },

    finishViaPointDrag: function (e) {
        if (!this._viaPointDrag) {
            return;
        }
        const {dragged} = this._viaPointDrag;
        const latlng = e.latlng || this._viaPointDrag.marker.getLatLng();
        this.stopViaPointDrag();
        if (!dragged) {
            return;
        }
        this._viaPoints.push(L.latLng(latlng));
        this.updateMarkers();
        this.buildRoute();
    },

    stopViaPointDrag: function () {
        if (!this._viaPointDrag) {
            return;
        }
        const {marker, mapDraggingEnabled} = this._viaPointDrag;
        this._markers.removeLayer(marker);
        this._viaPointDrag = null;
        this._map?.off('mousemove', this.dragViaPoint, this);
        this._map?.off('mouseup', this.finishViaPointDrag, this);
        if (mapDraggingEnabled) {
            this._map?.dragging.enable();
        }
    },

    buildRoute: async function () {
        this._routeLayer.clearLayers();
        this._status.textContent = 'Building route…';
        this._request?.abort();
        this._request = new AbortController();
        const from = this._from;
        const to = this._to;
        const viaPoints = this._viaPoints.slice();
        const profile = this._profile;
        const costing = PROFILES[profile];
        const costingOptions = {};
        if (profile === 'driving') {
            costingOptions.auto = {
                use_tolls: this._avoidTolls ? 0 : 0.5, // eslint-disable-line camelcase
                exclude_unpaved: this._avoidUnpaved, // eslint-disable-line camelcase
            };
        } else if (profile === 'motorcycle') {
            costingOptions.motorcycle = {
                use_tolls: this._avoidTolls ? 0 : 0.5, // eslint-disable-line camelcase
                use_trails: this._avoidUnpaved ? 0 : 0.5, // eslint-disable-line camelcase
            };
        }
        const request = {
            locations: [
                {lat: from.lat, lon: from.lng},
                ...viaPoints.map((latlng) => ({lat: latlng.lat, lon: latlng.lng})),
                {lat: to.lat, lon: to.lng},
            ],
            costing,
            costing_options: costingOptions, // eslint-disable-line camelcase
            units: 'kilometers',
        };
        try {
            const response = await fetch(`${ROUTING_URL}?json=${encodeURIComponent(JSON.stringify(request))}`, {
                signal: this._request.signal,
            });
            if (!response.ok) {
                throw new Error(`Routing service returned ${response.status}`);
            }
            const data = await response.json();
            if (
                !data.trip?.legs?.length ||
                this._from !== from ||
                this._to !== to ||
                this._profile !== profile ||
                this._viaPoints.length !== viaPoints.length ||
                this._viaPoints.some((point, index) => point !== viaPoints[index])
            ) {
                throw new Error('No route found');
            }
            const coordinates = data.trip.legs.flatMap((leg, index) => {
                const points = decodePolyline(leg.shape);
                return index === 0 ? points : points.slice(1);
            });
            const route = {
                duration: data.trip.summary.time,
                distance: data.trip.summary.length * 1000,
                geometry: {type: 'LineString', coordinates},
            };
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
        this._viaPoints = [];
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
