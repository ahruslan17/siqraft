import { base64ToBytes } from '../backend/base64.js';

/** Saves a `.siq` received from the backend through the browser download flow. */
export function downloadBase64(name: string, base64: string): void {
  const bytes = base64ToBytes(base64);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: 'application/x-siq' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name.endsWith('.siq') ? name : `${name}.siq`;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
