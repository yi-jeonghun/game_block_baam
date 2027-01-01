// CSS pixels, independent of the scaled game canvas. A normal touch can
// drift slightly even when the player intends to tap rather than drag.
export const POWER_TAP_SLOP = 12;
export type PowerPress = { id: number; x: number; y: number; moved: boolean };
type PointerPosition = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;
type ButtonRect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

export function trackPowerPress(press: PowerPress, pointer: PointerPosition) {
  if (press.id !== pointer.pointerId) return false;
  if (Math.hypot(pointer.clientX - press.x, pointer.clientY - press.y) > POWER_TAP_SLOP) {
    press.moved = true;
  }
  return true;
}

export function isPowerTap(press: PowerPress, pointer: PointerPosition, rect: ButtonRect) {
  if (!trackPowerPress(press, pointer) || press.moved) return false;
  const { clientX: x, clientY: y } = pointer;
  return x >= rect.left - POWER_TAP_SLOP && x <= rect.right + POWER_TAP_SLOP
    && y >= rect.top - POWER_TAP_SLOP && y <= rect.bottom + POWER_TAP_SLOP;
}

// A pointer release already activates the button. Only the native
// non-pointer click (keyboard or assistive technology) is a fallback.
export function isNonPointerClick(event: MouseEvent) {
  return event.detail === 0 && !(event as PointerEvent).pointerType;
}
