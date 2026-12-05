export function lightingPath(hash) {
  return `lighting/v1/${hash}.bin`;
}

export function lightingRequest(kind, limit, orientation, faces, mobile) {
  const data = new Uint8Array(48 + faces.reduce((size, face) => size + face.length, 0));
  const view = new DataView(data.buffer);
  view.setUint32(0, kind, true);
  view.setUint32(4, limit, true);
  orientation.forEach((angle, index) => view.setFloat32(8 + index * 4, angle, true));
  view.setUint32(20, mobile ? 1 : 0, true);
  let offset = 24;
  for (const face of faces) {
    view.setUint32(offset, face.length, true);
    data.set(face, offset + 4);
    offset += 4 + face.length;
  }
  return data;
}

export function validLighting(result, request) {
  const bytes = ArrayBuffer.isView(result) ? result : new Uint8Array(result);
  if (bytes.length < 84 || String.fromCharCode(...bytes.subarray(0, 4)) !== "RSL1") return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const query = new DataView(request.buffer, request.byteOffset, request.byteLength);
  const kind = view.getUint32(4, true);
  const size = view.getUint32(8, true);
  if (kind !== query.getUint32(0, true) || !size || size > query.getUint32(4, true)) return false;
  for (let offset = 12; offset < 84; offset += 4) if (!Number.isFinite(view.getFloat32(offset, true))) return false;
  let pixels = kind === 1 ? size * size : 0;
  for (let mip = size; mip >= 1; mip >>= 1) pixels += mip * mip;
  return bytes.length === 84 + pixels * 24;
}
