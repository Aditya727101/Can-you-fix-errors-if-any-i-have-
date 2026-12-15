import React, { useRef, useState } from 'react';

interface MobileControlsProps {
  onMove: (x: number, y: number) => void;
  onLook: (dx: number, dy: number) => void;
  onShoot: (down: boolean) => void;
  onAim: (down: boolean) => void;
  onJump: () => void;
  onSprint: (down: boolean) => void;
  onReload: () => void;
  onSwitchWeapon: () => void;
}

export const MobileControls: React.FC<MobileControlsProps> = ({
  onMove,
  onLook,
  onShoot,
  onAim,
  onJump,
  onSprint,
  onReload,
  onSwitchWeapon,
}) => {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [aiming, setAiming] = useState(false);
  const [sprinting, setSprinting] = useState(false);
  const stickCenter = useRef<{ x: number; y: number } | null>(null);
  const lookLast = useRef<{ x: number; y: number } | null>(null);

  const handleStickStart = (e: React.TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    stickCenter.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateStick(t.clientX, t.clientY);
  };

  const handleStickMove = (e: React.TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t || !stickCenter.current) return;
    updateStick(t.clientX, t.clientY);
  };

  const handleStickEnd = () => {
    stickCenter.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const updateStick = (clientX: number, clientY: number) => {
    if (!stickCenter.current) return;
    const maxR = 42;
    let dx = clientX - stickCenter.current.x;
    let dy = clientY - stickCenter.current.y;
    const d = Math.hypot(dx, dy);
    if (d > maxR) {
      dx = (dx / d) * maxR;
      dy = (dy / d) * maxR;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / maxR, dy / maxR);
  };

  const handleLookStart = (e: React.TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    lookLast.current = { x: t.clientX, y: t.clientY };
  };

  const handleLookMove = (e: React.TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t || !lookLast.current) return;
    const dx = t.clientX - lookLast.current.x;
    const dy = t.clientY - lookLast.current.y;
    lookLast.current = { x: t.clientX, y: t.clientY };
    onLook(dx, dy);
  };

  const handleLookEnd = () => {
    lookLast.current = null;
  };

  return (
    <div className="fixed inset-0 pointer-events-none z-30">
      {/* Right-side invisible camera look touch zone */}
      <div
        className="fixed top-20 right-0 bottom-36 left-1/2 pointer-events-auto"
        onTouchStart={handleLookStart}
        onTouchMove={handleLookMove}
        onTouchEnd={handleLookEnd}
      />

      {/* Left virtual movement joystick */}
      <div
        className="fixed bottom-8 left-6 w-28 h-28 rounded-full bg-[#0e151d]/75 border-2 border-slate-500/70 pointer-events-auto flex items-center justify-center"
        onTouchStart={handleStickStart}
        onTouchMove={handleStickMove}
        onTouchEnd={handleStickEnd}
        aria-label="Movement Joystick"
      >
        <div
          className="w-11 h-11 rounded-full bg-amber-400/90 border-2 border-slate-900"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      {/* Left Sprint Toggle */}
      <button
        type="button"
        onClick={() => {
          const next = !sprinting;
          setSprinting(next);
          onSprint(next);
        }}
        className={`fixed bottom-40 left-8 w-12 h-12 rounded-full pointer-events-auto text-xs font-bold border ${
          sprinting
            ? 'bg-amber-500 text-slate-950 border-amber-300'
            : 'bg-[#0e151d]/85 text-slate-200 border-slate-600'
        }`}
      >
        RUN
      </button>

      {/* Right Action Cluster (Shoot, Aim, Jump, Reload, Swap) */}
      <div className="fixed bottom-24 right-5 pointer-events-auto flex flex-col items-end gap-2.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onSwitchWeapon}
            className="w-12 h-12 rounded-full bg-[#0e151d]/85 border border-slate-600 text-xs font-bold text-white"
          >
            SWAP
          </button>
          <button
            type="button"
            onClick={onReload}
            className="w-12 h-12 rounded-full bg-[#0e151d]/85 border border-slate-600 text-xs font-bold text-white"
          >
            RLD
          </button>
          <button
            type="button"
            onClick={onJump}
            className="w-12 h-12 rounded-full bg-[#0e151d]/85 border border-slate-600 text-xs font-bold text-white"
          >
            JMP
          </button>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              const next = !aiming;
              setAiming(next);
              onAim(next);
            }}
            className={`w-14 h-14 rounded-full border-2 text-xs font-bold ${
              aiming
                ? 'bg-sky-500 text-slate-950 border-sky-200'
                : 'bg-[#0e151d]/88 text-white border-slate-500'
            }`}
          >
            AIM
          </button>
          <button
            type="button"
            onTouchStart={(e) => {
              e.preventDefault();
              onShoot(true);
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              onShoot(false);
            }}
            className="w-20 h-20 rounded-full bg-amber-500 active:bg-amber-400 border-2 border-amber-200 text-slate-950 font-display font-bold text-sm shadow-lg"
          >
            FIRE
          </button>
        </div>
      </div>
    </div>
  );
};
