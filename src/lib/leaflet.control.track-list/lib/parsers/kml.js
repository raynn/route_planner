import {decode as utf8_decode} from 'utf8';
import {xmlGetNodeText} from './xmlUtils';
import stripBom from '~/lib/stripBom';
import jsInflate from './jsInflate';

function getIconStyle(style, resolveIconUrl) {
    const iconStyle = style.getElementsByTagName('IconStyle')[0];
    if (!iconStyle) {
        return null;
    }
    const href = iconStyle.getElementsByTagName('href')[0];
    if (!href) {
        return null;
    }
    const url = xmlGetNodeText(href).trim();
    if (!url) {
        return null;
    }
    const scaleElement = iconStyle.getElementsByTagName('scale')[0];
    const scale = scaleElement ? Number(xmlGetNodeText(scaleElement)) : 1;
    return {url: resolveIconUrl(url), scale: Number.isFinite(scale) && scale > 0 ? scale : 1};
}

function getKmlStyles(dom, resolveIconUrl) {
    const styles = new Map();
    for (const style of dom.getElementsByTagName('Style')) {
        const id = style.getAttribute('id');
        const iconStyle = getIconStyle(style, resolveIconUrl);
        if (id && iconStyle) {
            styles.set(`#${id}`, iconStyle);
        }
    }
    for (const styleMap of dom.getElementsByTagName('StyleMap')) {
        const id = styleMap.getAttribute('id');
        const normalPair = Array.from(styleMap.getElementsByTagName('Pair')).find((pair) =>
            xmlGetNodeText(pair.getElementsByTagName('key')[0]).trim() === 'normal'
        );
        const styleUrl = normalPair && normalPair.getElementsByTagName('styleUrl')[0];
        if (id && styleUrl) {
            styles.set(`#${id}`, xmlGetNodeText(styleUrl).trim());
        }
    }
    return styles;
}

function getPointIcon(placemark, styles, resolveIconUrl) {
    const inlineStyle = placemark.getElementsByTagName('Style')[0];
    let iconStyle = inlineStyle && getIconStyle(inlineStyle, resolveIconUrl);
    if (iconStyle) {
        return iconStyle;
    }
    const styleUrl = placemark.getElementsByTagName('styleUrl')[0];
    let styleRef = styleUrl && xmlGetNodeText(styleUrl).trim();
    const visited = new Set();
    while (styleRef && !visited.has(styleRef)) {
        visited.add(styleRef);
        const style = styles.get(styleRef);
        if (!style) {
            return null;
        }
        if (typeof style === 'string') {
            styleRef = style;
        } else {
            iconStyle = style;
            break;
        }
    }
    return iconStyle || null;
}

function decodeKmlText(node) {
    const text = xmlGetNodeText(node) || '';
    try {
        return utf8_decode(text);
    } catch (e) {
        return text;
    }
}

function getExtendedData(placemark) {
    const extendedData = placemark.getElementsByTagName('ExtendedData')[0];
    if (!extendedData) {
        return [];
    }
    const fields = [];
    const dataElements = [...extendedData.getElementsByTagName('Data'),
        ...extendedData.getElementsByTagName('SimpleData')];
    for (const data of dataElements) {
        const name = data.getAttribute('name');
        const displayName = data.getElementsByTagName('displayName')[0];
        const value = data.getElementsByTagName('value')[0] || data;
        if (name) {
            fields.push({name: decodeKmlText(displayName) || name, value: decodeKmlText(value)});
        }
    }
    return fields;
}

function parseKml(txt, name, resolveIconUrl = (url) => url) {
    var error;
    function getLinestringPoints(coordinates_element) {
        // convert multiline text value of tag to single line
        var coordinates_string = xmlGetNodeText(coordinates_element);
        var points_strings = coordinates_string.split(/\s+/u);
        var points = [];
        for (var i = 0; i < points_strings.length; i++) {
            if (points_strings[i].length) {
                var point = points_strings[i].split(',');
                var lat = parseFloat(point[1]);
                var lng = parseFloat(point[0]);
                if (isNaN(lat) || isNaN(lng)) {
                    error = 'CORRUPT';
                    break;
                }
                points.push({lat: lat, lng: lng});
            }
        }
        return points;
    }

    function getPlacemarkName(element) {
        let parent = element;
        while (parent && parent.nodeName !== 'Placemark') {
            parent = parent.parentNode;
        }
        const nameElement = parent && parent.getElementsByTagName('name')[0];
        return nameElement ? decodeKmlText(nameElement) : '';
    }

    function getLinestrings(xml) {
        var segments_elements = xml.getElementsByTagName('LineString');
        var segments = [];
        for (var i = 0; i < segments_elements.length; i++) {
            var coordinates_element = segments_elements[i].getElementsByTagName('coordinates');
            if (coordinates_element.length) {
                var segment_points = getLinestringPoints(coordinates_element[0]);
                if (segment_points.length) {
                    segment_points.name = getPlacemarkName(segments_elements[i]);
                    segments.push(segment_points);
                }
            }
        }
        return segments;
    }

    function getPoints(dom) {
        var points = [],
            placemarks, i, coord, name, lat, lng, pointObjs;
        const styles = getKmlStyles(dom, resolveIconUrl);
        placemarks = dom.getElementsByTagName('Placemark');
        for (i = 0; i < placemarks.length; i++) {
            pointObjs = placemarks[i].getElementsByTagName('Point');
            if (pointObjs.length === 0) {
                continue;
            } else if (pointObjs.length > 1) {
                error = 'CORRUPT';
                break;
            }
            coord = pointObjs[0].getElementsByTagName('coordinates');
            if (coord.length !== 1) {
                error = 'CORRUPT';
                break;
            }
            coord = xmlGetNodeText(coord[0]);
            coord = coord.split(',');
            lat = parseFloat(coord[1]);
            lng = parseFloat(coord[0]);
            if (isNaN(lat) || isNaN(lng)) {
                error = 'CORRUPT';
                break;
            }
            name = '';
            const nameTags = placemarks[i].getElementsByTagName('name');
            if (nameTags[0]) {
                name = decodeKmlText(nameTags[0]);
            }
            const icon = getPointIcon(placemarks[i], styles, resolveIconUrl);
            const description = placemarks[i].getElementsByTagName('description')[0];
            const point = {
                name: name,
                lat: lat,
                lng: lng,
                description: description ? decodeKmlText(description) : '',
                extendedData: getExtendedData(placemarks[i]),
            };
            if (icon) {
                point.iconUrl = icon.url;
                point.iconScale = icon.scale;
            }
            points.push(point);
        }
        return points;
    }

    function getTracks(dom) {
        const segments = [];
        for (const track of dom.getElementsByTagName('gx_Track')) {
            const points = [];
            for (const coord of track.getElementsByTagName('gx_coord')) {
                const [lng, lat] = (xmlGetNodeText(coord) ?? '').split(/\s+/u).map(Number);
                if (isNaN(lat) || isNaN(lng)) {
                    error = 'CORRUPT';
                    break;
                }
                points.push({lat, lng});
            }
            if (points.length > 0) {
                points.name = getPlacemarkName(track);
                segments.push(points);
            }
        }
        return segments;
    }

    txt = stripBom(txt);
    txt = txt.replace(/<([^ >]+):([^ >]+)/ug, '<$1_$2');
    let dom;
    try {
        dom = (new DOMParser()).parseFromString(txt, "text/xml");
    } catch (e) {
        return null;
    }
    if (dom.documentElement.nodeName === 'parsererror') {
        return null;
    }
    if (dom.getElementsByTagName('kml').length === 0) {
        return null;
    }

    return [{name: name, tracks: [...getLinestrings(dom), ...getTracks(dom)], points: getPoints(dom), error: error}];
}

function unpackKmzEntry(entry) {
    if (entry.compressionMethod === 0) {
        return entry.data;
    }
    if (entry.compressionMethod === 8) {
        return jsInflate(entry.data, entry.uncompressedSize);
    }
    return null;
}

function getImageMimeType(filename) {
    const extension = filename.split('.').pop().toLowerCase();
    return {
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        gif: 'image/gif',
        webp: 'image/webp',
    }[extension] || null;
}

function getZipUint16(data, offset) {
    return data.charCodeAt(offset) | (data.charCodeAt(offset + 1) << 8);
}

function getZipUint32(data, offset) {
    return (data.charCodeAt(offset) |
        (data.charCodeAt(offset + 1) << 8) |
        (data.charCodeAt(offset + 2) << 16) |
        (data.charCodeAt(offset + 3) << 24)) >>> 0;
}

function readKmzEntries(data) {
    const endOfCentralDirectory = 0x06054b50;
    let endOffset = -1;
    for (let offset = data.length - 22; offset >= Math.max(0, data.length - 65557); offset--) {
        if (getZipUint32(data, offset) === endOfCentralDirectory) {
            endOffset = offset;
            break;
        }
    }
    if (endOffset === -1) {
        throw new Error('Invalid zip file');
    }
    const entriesCount = getZipUint16(data, endOffset + 10);
    let centralDirectoryOffset = getZipUint32(data, endOffset + 16);
    const entries = [];
    for (let entryIndex = 0; entryIndex < entriesCount; entryIndex++) {
        if (getZipUint32(data, centralDirectoryOffset) !== 0x02014b50) {
            throw new Error('Invalid central directory entry');
        }
        const flags = getZipUint16(data, centralDirectoryOffset + 8);
        const compressionMethod = getZipUint16(data, centralDirectoryOffset + 10);
        const compressedSize = getZipUint32(data, centralDirectoryOffset + 20);
        const uncompressedSize = getZipUint32(data, centralDirectoryOffset + 24);
        const fileNameLength = getZipUint16(data, centralDirectoryOffset + 28);
        const extraLength = getZipUint16(data, centralDirectoryOffset + 30);
        const commentLength = getZipUint16(data, centralDirectoryOffset + 32);
        const localHeaderOffset = getZipUint32(data, centralDirectoryOffset + 42);
        const fileName = data.substr(centralDirectoryOffset + 46, fileNameLength);
        if (getZipUint32(data, localHeaderOffset) !== 0x04034b50) {
            throw new Error('Invalid local file header');
        }
        const localFileNameLength = getZipUint16(data, localHeaderOffset + 26);
        const localExtraLength = getZipUint16(data, localHeaderOffset + 28);
        const contentOffset = localHeaderOffset + 30 + localFileNameLength + localExtraLength;
        entries.push({
            fileName: flags & 0x0800 ? utf8_decode(fileName) : fileName,
            compressionMethod,
            uncompressedSize,
            data: data.substr(contentOffset, compressedSize),
        });
        centralDirectoryOffset += 46 + fileNameLength + extraLength + commentLength;
    }
    return entries;
}

function parseKmz(txt, name) {
    var uncompressed;
    let entries;
    try {
        entries = readKmzEntries(txt);
    } catch (e) {
        return null;
    }
    var tracks = [],
        points = [],
        geodata,
        error;
    var hasDocKml = false;
    const icons = new Map();
    var i, entry;
    for (i = 0; i < entries.length; i++) {
        entry = entries[i];
        if (entry.fileName === 'doc.kml') {
            hasDocKml = true;
            break;
        }
    }
    if (!hasDocKml) {
        return null;
    }

    for (entry of entries) {
        const mimeType = getImageMimeType(entry.fileName);
        if (!mimeType) {
            continue;
        }
        const image = unpackKmzEntry(entry);
        if (image === null) {
            return null;
        }
        icons.set(entry.fileName, `data:${mimeType};base64,${btoa(image)}`);
    }

    for (i = 0; i < entries.length; i++) {
        entry = entries[i];
        if (entry.fileName.match(/\.kml$/iu)) {
            uncompressed = unpackKmzEntry(entry);
            if (uncompressed === null) {
                return null;
            }
            geodata = parseKml(uncompressed, 'dummmy', (url) => icons.get(url) || url);
            if (geodata) {
                error = error || geodata[0].error;
                tracks.push(...geodata[0].tracks);
                points.push(...geodata[0].points);
            }
        }
    }

    geodata = [{name: name, error: error, tracks: tracks, points: points}];
    return geodata;
}

export {parseKml, parseKmz};
