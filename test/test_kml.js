import {parseKml} from '~/lib/leaflet.control.track-list/lib/parsers/kml';

suite('KML parser');

test('reads point icons from shared styles and StyleMaps', function () {
    const kml = `
        <kml><Document>
            <Style id="camp"><IconStyle><scale>1.1</scale>
                <Icon><href>https://example.com/camp.png</href></Icon>
            </IconStyle></Style>
            <StyleMap id="camp-map"><Pair><key>normal</key>
                <styleUrl>#camp</styleUrl></Pair></StyleMap>
            <Placemark><name>Camp</name><styleUrl>#camp-map</styleUrl>
                <Point><coordinates>20,44,0</coordinates></Point></Placemark>
            <Placemark><name>Water</name><Style><IconStyle>
                <Icon><href>https://example.com/water.png</href></Icon>
            </IconStyle></Style><Point><coordinates>21,45,0</coordinates></Point></Placemark>
        </Document></kml>`;

    const [track] = parseKml(kml, 'test');

    assert.deepEqual(track.points, [
        {
            name: 'Camp',
            lat: 44,
            lng: 20,
            iconUrl: 'https://example.com/camp.png',
            iconScale: 1.1,
        },
        {
            name: 'Water',
            lat: 45,
            lng: 21,
            iconUrl: 'https://example.com/water.png',
            iconScale: 1,
        },
    ]);
});
