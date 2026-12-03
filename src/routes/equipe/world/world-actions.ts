import type { Pt, V2Map } from './world-v2-check';
import { nearestSign, onSign, type ReadSign } from './world-signs';
import { nearestSeat, onSeat, seatTaken, type PlayerSeat } from './world-sit';
import { nearestPc, pcDistance, type WorldPc } from './world-pcs';

export interface Movable { x: number; y: number; setPosition(x: number, y: number): unknown }

export type Offer = { kind: 'sign'; sign: ReadSign } | { kind: 'seat'; seat: PlayerSeat } | { kind: 'pc'; pc: WorldPc };

export interface Computers { list: readonly WorldPc[]; use: () => void }

export class VillageActions {
  reading: ReadSign | null = null;
  seat: PlayerSeat | null = null;
  private back: Pt | null = null;

  constructor(
    private readonly map: V2Map,
    private readonly signs: readonly ReadSign[],
    private readonly seats: readonly PlayerSeat[],
    private readonly avatar: Movable,
    private readonly taken: () => Pt[],
    private readonly landing: (back: Pt) => Pt = (back) => back,
    private readonly computers?: Computers,
  ) {}

  get busy(): boolean {
    return this.reading !== null || this.seat !== null;
  }

  offer(): Offer | null {
    if (this.busy) return null;
    const sign = nearestSign(this.avatar, this.signs);
    const pc = this.computers ? nearestPc(this.map, this.avatar, this.computers.list) : null;
    const seat = this.seatOffer();
    const far = (p: Pt): number => Math.hypot(p.x - this.avatar.x, p.y - this.avatar.y);
    // a desk chair is always closer than its computer, so the computer takes the key
    if (pc && (!sign || pcDistance(this.avatar, pc) <= far(sign))) return { kind: 'pc', pc };
    if (sign && (!seat || far(sign) <= far(seat))) return { kind: 'sign', sign };
    return seat ? { kind: 'seat', seat } : null;
  }

  private seatOffer(): PlayerSeat | null {
    return nearestSeat(this.map, this.avatar, this.seats, this.taken());
  }

  private under(p: Pt): Offer | null {
    const sign = nearestSign(this.avatar, this.signs);
    if (sign && onSign(p, sign)) return { kind: 'sign', sign };
    const seat = this.seatOffer();
    return seat && onSeat(p, seat) ? { kind: 'seat', seat } : null;
  }

  interact(): boolean {
    if (this.reading) { this.reading = null; return true; }
    if (this.seat) { this.stand(); return true; }
    const o = this.offer();
    if (!o) return false;
    this.accept(o);
    return true;
  }

  private accept(o: Offer): void {
    if (o.kind === 'sign') { this.reading = o.sign; return; }
    if (o.kind === 'pc') { this.computers?.use(); return; }
    this.back = { x: this.avatar.x, y: this.avatar.y };
    this.seat = o.seat;
    this.avatar.setPosition(o.seat.x, o.seat.y);
  }

  stand(): void {
    if (!this.seat || !this.back) return;
    const to = this.landing(this.back);
    this.avatar.setPosition(to.x, to.y);
    this.seat = null;
    this.back = null;
  }

  tap(p: Pt, onPrompt: boolean): boolean {
    if (this.busy) {
      if (onPrompt) return this.interact();
      this.reading = null;
      return false;
    }
    const o = onPrompt ? this.offer() : this.under(p);
    if (!o) return false;
    this.accept(o);
    return true;
  }

  step(): void {
    if (this.seat && seatTaken(this.seat, this.taken())) this.stand();
    if (this.reading && nearestSign(this.avatar, [this.reading]) === null) this.reading = null;
  }
}
