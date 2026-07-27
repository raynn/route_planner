import L from 'leaflet';

import {makeButtonWithBar} from '~/lib/leaflet.control.commons';
import {notify} from '~/lib/notifications';
import './style.css';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const REQUEST_INTERVAL_MS = 1500;
const REQUEST_TIMEOUT_MS = 10000;

function has(tags, key, values) {
    return values.includes(tags[key]);
}

function category(group, title, color, selectors, matches) {
    return {group, title, color, selectors, matches};
}

const CATEGORIES = [
    category(
        'Outdoor',
        'Water Sources',
        '#1976d2',
        ['natural=spring', 'amenity=drinking_water'],
        (t) => has(t, 'natural', ['spring']) || has(t, 'amenity', ['drinking_water'])
    ),
    category('Outdoor', 'Shelters', '#795548', ['amenity=shelter'], (t) => t.amenity === 'shelter'),
    category('Outdoor', 'Camping grounds', '#388e3c', ['tourism=camp_site'], (t) => t.tourism === 'camp_site'),
    category('Outdoor', 'Picnic sites', '#8d6e63', ['tourism=picnic_site'], (t) => t.tourism === 'picnic_site'),
    category('Outdoor', 'Peaks', '#6d4c41', ['natural=peak'], (t) => t.natural === 'peak'),
    category('Outdoor', 'Waterfalls', '#0288d1', ['waterway=waterfall'], (t) => t.waterway === 'waterfall'),
    category('Outdoor', 'Viewpoints', '#5d4037', ['tourism=viewpoint'], (t) => t.tourism === 'viewpoint'),
    category('Outdoor', 'Mountain passes', '#7b1fa2', ['mountain_pass=yes'], (t) => t.mountain_pass === 'yes'),
    category('Outdoor', 'Caves', '#616161', ['natural=cave_entrance'], (t) => t.natural === 'cave_entrance'),
    category('Outdoor', 'Guideposts', '#455a64', ['information=guidepost'], (t) => t.information === 'guidepost'),
    category(
        'Outdoor',
        'Water objects',
        '#039be5',
        ['natural=water', 'waterway=stream', 'waterway=river'],
        (t) => has(t, 'natural', ['water']) || has(t, 'waterway', ['stream', 'river'])
    ),
    category('Outdoor', 'Watermills', '#546e7a', ['man_made=watermill'], (t) => t.man_made === 'watermill'),
    category('Places', 'Attractions', '#e64a19', ['tourism=attraction'], (t) => t.tourism === 'attraction'),
    category('Places', 'Historical objects', '#6d4c41', ['historic=*'], (t) => Boolean(t.historic)),
    category('Places', 'Museums', '#8e24aa', ['tourism=museum'], (t) => t.tourism === 'museum'),
    category(
        'Places',
        'Accomodation',
        '#5e35b1',
        ['tourism=hotel', 'tourism=hostel', 'tourism=guest_house', 'tourism=alpine_hut'],
        (t) => has(t, 'tourism', ['hotel', 'hostel', 'guest_house', 'alpine_hut'])
    ),
    category('Places', 'Toilets and showers', '#00838f', ['amenity=toilets', 'amenity=shower'], (t) =>
        has(t, 'amenity', ['toilets', 'shower'])
    ),
    category(
        'Places',
        'Food and drink',
        '#ef6c00',
        ['amenity=restaurant', 'amenity=cafe', 'amenity=fast_food', 'amenity=bar', 'amenity=pub'],
        (t) => has(t, 'amenity', ['restaurant', 'cafe', 'fast_food', 'bar', 'pub'])
    ),
    category(
        'Places',
        'Religious place',
        '#6a1b9a',
        ['amenity=place_of_worship'],
        (t) => t.amenity === 'place_of_worship'
    ),
    category('Places', 'For kids', '#f9a825', ['leisure=playground'], (t) => t.leisure === 'playground'),
    category('Places', 'Artwork', '#c2185b', ['tourism=artwork'], (t) => t.tourism === 'artwork'),
    category('Places', 'ATMs', '#2e7d32', ['amenity=atm'], (t) => t.amenity === 'atm'),
    category('Car and motorcycle', 'Gas stations', '#d32f2f', ['amenity=fuel'], (t) => t.amenity === 'fuel'),
    category('Car and motorcycle', 'Parking', '#1565c0', ['amenity=parking'], (t) => t.amenity === 'parking'),
    category(
        'Car and motorcycle',
        'Charging stations',
        '#00897b',
        ['amenity=charging_station'],
        (t) => t.amenity === 'charging_station'
    ),
    category(
        'Car and motorcycle',
        'RV parks',
        '#43a047',
        ['tourism=caravan_site'],
        (t) => t.tourism === 'caravan_site'
    ),
    category('Car and motorcycle', 'Motorcycle shops', '#424242', ['shop=motorcycle'], (t) => t.shop === 'motorcycle'),
    category('Shops', 'Grocery stores', '#7cb342', ['shop=supermarket', 'shop=convenience', 'shop=greengrocer'], (t) =>
        has(t, 'shop', ['supermarket', 'convenience', 'greengrocer'])
    ),
    category(
        'Transport',
        'Train stations and bus stops',
        '#3949ab',
        ['railway=station', 'highway=bus_stop'],
        (t) => t.railway === 'station' || t.highway === 'bus_stop'
    ),
    category('Transport', 'Ferry', '#0277bd', ['amenity=ferry_terminal'], (t) => t.amenity === 'ferry_terminal'),
];

const CATEGORY_ICONS = {
    'Water Sources': 'water_drop',
    'Shelters': 'home',
    'Camping grounds': 'camping',
    'Picnic sites': 'outdoor_grill',
    'Peaks': 'landscape',
    'Waterfalls': 'waterfall_chart',
    'Viewpoints': 'visibility',
    'Mountain passes': 'hiking',
    'Caves': 'terrain',
    'Guideposts': 'signpost',
    'Water objects': 'water',
    'Watermills': 'water',
    'Attractions': 'attractions',
    'Historical objects': 'account_balance',
    'Museums': 'museum',
    'Accomodation': 'bed',
    'Toilets and showers': 'shower',
    'Food and drink': 'restaurant',
    'Religious place': 'church',
    'For kids': 'toys',
    'Artwork': 'palette',
    'ATMs': 'atm',
    'Gas stations': 'local_gas_station',
    'Parking': 'local_parking',
    'Charging stations': 'ev_station',
    'RV parks': 'rv_hookup',
    'Motorcycle shops': 'two_wheeler',
    'Grocery stores': 'shopping_cart',
    'Train stations and bus stops': 'directions_bus',
    'Ferry': 'directions_boat',
};

function escapeHtml(value) {
    const element = document.createElement('div');
    element.textContent = value;
    return element.innerHTML;
}

const PoiControl = L.Control.extend({
    options: {position: 'bottomleft'},

    initialize: function (options) {
        L.Control.prototype.initialize.call(this, options);
        this._enabled = new Set();
        this._markers = L.layerGroup();
        this._cache = new Map();
    },

    onAdd: function (map) {
        this._map = map;
        const {container, link, icon, barContainer} = makeButtonWithBar(
            'poi-control',
            'Places',
            'material-symbols-outlined'
        );
        this._container = container;
        icon.textContent = 'location_on';
        L.DomUtil.addClass(barContainer, 'poi-control-panel');
        this._panel = barContainer;
        this._header = L.DomUtil.create('header', 'poi-control-header', barContainer);
        this._content = L.DomUtil.create('div', 'poi-control-scroll', barContainer);
        L.DomEvent.on(link, 'click', this.togglePanel, this);
        this.render();
        map.on('moveend', this.scheduleLoad, this);
        map.addLayer(this._markers);
        return this._container;
    },

    onRemove: function (map) {
        map.off('moveend', this.scheduleLoad, this);
        this._request?.abort();
        map.removeLayer(this._markers);
    },

    togglePanel: function () {
        this._container.classList.toggle('active');
    },

    render: function () {
        this._header.innerHTML =
            '<strong>Places</strong><button type="button" class="poi-control-hide">Hide all</button>';
        this._content.innerHTML = '';
        this._header.querySelector('.poi-control-hide').addEventListener('click', this.disableAll.bind(this));
        let group;
        for (const item of CATEGORIES) {
            if (group !== item.group) {
                group = item.group;
                const heading = L.DomUtil.create('h3', '', this._content);
                heading.textContent = group;
            }
            const row = L.DomUtil.create('label', 'poi-control-category', this._content);
            const icon = L.DomUtil.create('span', 'poi-control-icon material-symbols-outlined', row);
            icon.style.color = item.color;
            icon.textContent = CATEGORY_ICONS[item.title];
            const title = L.DomUtil.create('span', '', row);
            title.textContent = item.title;
            const input = L.DomUtil.create('input', '', row);
            input.type = 'checkbox';
            input.checked = this._enabled.has(item.title);
            input.addEventListener('change', () => this.setCategory(item.title, input.checked));
        }
    },

    setCategory: function (title, enabled) {
        this._enabled[enabled ? 'add' : 'delete'](title);
        this.load();
    },

    disableAll: function () {
        this._enabled.clear();
        this._markers.clearLayers();
        this.render();
    },

    scheduleLoad: function () {
        clearTimeout(this._loadTimeout);
        this._loadTimeout = setTimeout(() => this.load(), 400);
    },

    load: async function () {
        if (!this._enabled.size || this._map.getZoom() < 11) {
            this._markers.clearLayers();
            return;
        }
        const bounds = this._map.getBounds();
        const selected = CATEGORIES.filter((item) => this._enabled.has(item.title));
        const bbox = [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()]
            .map((coordinate) => coordinate.toFixed(4))
            .join(',');
        const selectors = selected
            .flatMap((item) => item.selectors)
            .map((item) => {
                const [key, value] = item.split('=');
                const filter = value === '*' ? `["${key}"]` : `["${key}"="${value}"]`;
                return `node${filter}(${bbox});way${filter}(${bbox});`;
            });
        const query = `[out:json][timeout:10];(${selectors.join('')});out center tags 500;`;
        const cacheKey = `${[...this._enabled].sort().join('|')}:${bbox}`;
        if (this._retryCacheKey !== cacheKey) {
            this._retryCacheKey = cacheKey;
            this._retryCount = 0;
        }
        const cached = this._cache.get(cacheKey);
        if (cached) {
            this.showMarkers(cached, selected);
            return;
        }
        const wait = REQUEST_INTERVAL_MS - (Date.now() - (this._lastRequestAt || 0));
        if (wait > 0) {
            clearTimeout(this._loadTimeout);
            this._loadTimeout = setTimeout(() => this.load(), wait);
            return;
        }
        this._request?.abort();
        const request = new AbortController();
        this._request = request;
        this._lastRequestAt = Date.now();
        const timeout = setTimeout(() => request.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await fetch(`${OVERPASS_URL}?data=${encodeURIComponent(query)}`, {
                signal: request.signal,
            });
            if (response.status === 429 && this._retryCount < 2) {
                this._retryCount += 1;
                this._loadTimeout = setTimeout(() => this.load(), 3000 * this._retryCount);
                return;
            }
            if (!response.ok) {
                throw new Error(`Overpass returned ${response.status}`);
            }
            const elements = (await response.json()).elements;
            this._cache.set(cacheKey, elements);
            this.showMarkers(elements, selected);
        } catch (error) {
            if (error.name !== 'AbortError') {
                notify('Failed to load OSM places. Try again later.');
            }
        } finally {
            clearTimeout(timeout);
        }
    },

    showMarkers: function (elements, selected) {
        this._markers.clearLayers();
        const seen = new Set();
        for (const element of elements) {
            const position = element.type === 'node' ? element : element.center;
            if (!position || seen.has(`${element.type}/${element.id}`)) {
                continue;
            }
            seen.add(`${element.type}/${element.id}`);
            const tags = element.tags || {};
            const item = selected.find((poiCategory) => poiCategory.matches(tags));
            if (!item) {
                continue;
            }
            const placeName = tags.name || tags['name:en'] || tags['int_name'];
            if (!placeName) {
                continue;
            }
            const marker = L.marker([position.lat, position.lon], {
                icon: L.divIcon({
                    className: 'poi-map-icon',
                    html: `<span class="material-symbols-outlined" style="background-color:${item.color}">${
                        CATEGORY_ICONS[item.title]
                    }</span>`,
                    iconSize: [28, 28],
                    iconAnchor: [14, 14],
                }),
            });
            marker.bindPopup(
                `<strong>${escapeHtml(placeName)}</strong><br>${escapeHtml(
                    item.title
                )}<br><a target="_blank" rel="noopener" href="https://www.openstreetmap.org/${element.type}/${
                    element.id
                }">OpenStreetMap</a>`
            );
            this._markers.addLayer(marker);
        }
    },
});

export {PoiControl};
