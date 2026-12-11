// QR code drawing and an in-app QR scanner (camera + jsQR, or the native BarcodeDetector when present).
import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';

export function drawQR(canvas, text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 2;
  const px = Math.floor(canvas.width / (n + quiet * 2));
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const off = Math.floor((canvas.width - px * n) / 2);
  g.fillStyle = '#20303f';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(off + c * px, off + r * px, px, px);
}

export class Scanner {
  constructor(video, onText) {
    this.video = video;
    this.onText = onText;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.running = false;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This device has no camera access here. Type the code instead.');
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    await this.video.play();
    try {
      if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        this.detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      }
    } catch { this.detector = null; }
    this.running = true;
    this._tick();
  }

  async _tick() {
    if (!this.running) return;
    const v = this.video;
    if (v.readyState >= 2 && v.videoWidth) {
      let text = null;
      try {
        if (this.detector) {
          const found = await this.detector.detect(v);
          text = found[0]?.rawValue || null;
        } else {
          const s = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
          const w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
          this.canvas.width = w; this.canvas.height = h;
          this.ctx.drawImage(v, 0, 0, w, h);
          const img = this.ctx.getImageData(0, 0, w, h);
          text = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' })?.data || null;
        }
      } catch { /* keep scanning */ }
      if (text && this.running && this.onText(text)) { this.stop(); return; }
    }
    setTimeout(() => requestAnimationFrame(() => this._tick()), 120);
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
