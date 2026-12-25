/** Curves to short straight lines, shared by the font readers. */
export class Pen {
  contours: Float64Array[] = [];
  private pts: number[] = [];
  private x = 0;
  private y = 0;
  constructor(private k = 1) {}
  move(x: number, y: number): void { this.close(); this.pts.push(x * this.k, y * this.k); this.x = x; this.y = y; }
  line(x: number, y: number): void { this.pts.push(x * this.k, y * this.k); this.x = x; this.y = y; }
  quad(a: number, b: number, x: number, y: number): void {
    const { x: x0, y: y0 } = this;
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, u = 1 - t;
      this.pts.push((u * u * x0 + 2 * u * t * a + t * t * x) * this.k, (u * u * y0 + 2 * u * t * b + t * t * y) * this.k);
    }
    this.x = x; this.y = y;
  }
  cubic(a: number, b: number, c: number, d: number, x: number, y: number): void {
    const { x: x0, y: y0 } = this;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8, u = 1 - t;
      this.pts.push(
        (u * u * u * x0 + 3 * u * u * t * a + 3 * u * t * t * c + t * t * t * x) * this.k,
        (u * u * u * y0 + 3 * u * u * t * b + 3 * u * t * t * d + t * t * t * y) * this.k,
      );
    }
    this.x = x; this.y = y;
  }
  close(): void { if (this.pts.length >= 6) this.contours.push(Float64Array.from(this.pts)); this.pts = []; }
}
