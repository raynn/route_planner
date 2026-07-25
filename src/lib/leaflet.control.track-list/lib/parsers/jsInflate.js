import {inflateRaw} from 'pako';
import {stringToArrayBuffer, arrayBufferToString} from '~/lib/binary-strings';

function jsInflate(compressed, originalSize) {
    if (originalSize === 0) {
        return '';
    }
    const out = inflateRaw(new Uint8Array(stringToArrayBuffer(compressed)));
    if (out.length !== originalSize) {
        throw new Error('Invalid uncompressed size');
    }
    return arrayBufferToString(out.buffer);
}

export default jsInflate;
