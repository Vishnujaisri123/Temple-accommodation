import React, {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode
} from 'react';
import { Canvas } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { MeshoptDecoder } from 'meshoptimizer';
import { SWAMY_MODEL_PATH } from './templeAssets';

const configureGLTFLoader = (loader: {
  setMeshoptDecoder?: (decoder: typeof MeshoptDecoder) => void;
}) => {
  if (loader && typeof loader.setMeshoptDecoder === 'function') {
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
};

const detectWebGLSupport = (): boolean => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
};

/**
 * Independent cloned Swamy GLB instance so the opening temple journey's scene graph
 * and materials are never moved, mutated, or cleared. Keeps the model completely still.
 */
const ClosingSwamyModel: React.FC = () => {
  const gltf = useGLTF(SWAMY_MODEL_PATH, true, true, configureGLTFLoader);

  const { clonedScene, scale, offset } = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.frustumCulled = true;
      }
    });

    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = 2.35;
    const maxDim = Math.max(size.y, size.x * 0.85, 0.001);
    const s = targetHeight / maxDim;

    return {
      clonedScene: clone,
      scale: s,
      offset: [-center.x * s, -box.min.y * s - targetHeight * 0.48, -center.z * s] as [
        number,
        number,
        number
      ]
    };
  }, [gltf.scene]);

  return (
    <group position={offset} scale={[scale, scale, scale]} rotation={[0, -Math.PI / 2, 0]}>
      <primitive object={clonedScene} />
    </group>
  );
};

class GardenErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.warn('ClosingSwamiGarden fallback activated:', err, info);
    }
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

interface FloraSpec {
  id: string;
  side: 'left' | 'right' | 'bottom';
  leftPct: number;
  heightPx: number;
  kind: 'grass' | 'marigold' | 'lotus' | 'jasmine' | 'tulsi';
  baseTilt: number;
  hueShift?: number;
}

// Curated temple garden layout framing left, right, and lower edges while keeping Swamy unobstructed
const FLORA_SPECS: FloraSpec[] = [
  // Left border cluster
  { id: 'gl-1', side: 'left', leftPct: 2, heightPx: 185, kind: 'grass', baseTilt: -8 },
  { id: 'gl-2', side: 'left', leftPct: 5, heightPx: 230, kind: 'marigold', baseTilt: -4 },
  { id: 'gl-3', side: 'left', leftPct: 8, heightPx: 165, kind: 'tulsi', baseTilt: 5 },
  { id: 'gl-4', side: 'left', leftPct: 12, heightPx: 210, kind: 'lotus', baseTilt: -6 },
  { id: 'gl-5', side: 'left', leftPct: 15, heightPx: 150, kind: 'grass', baseTilt: 9 },
  { id: 'gl-6', side: 'left', leftPct: 19, heightPx: 180, kind: 'jasmine', baseTilt: -3 },
  { id: 'gl-7', side: 'left', leftPct: 22, heightPx: 135, kind: 'grass', baseTilt: 6 },
  { id: 'gl-8', side: 'left', leftPct: 26, heightPx: 118, kind: 'marigold', baseTilt: -5 },
  { id: 'gl-9', side: 'left', leftPct: 30, heightPx: 96, kind: 'grass', baseTilt: 8 },
  // Low center floor blades (kept short so Swamy stands cleanly above)
  { id: 'gc-1', side: 'bottom', leftPct: 35, heightPx: 72, kind: 'grass', baseTilt: -4 },
  { id: 'gc-2', side: 'bottom', leftPct: 39, heightPx: 64, kind: 'jasmine', baseTilt: 3 },
  { id: 'gc-3', side: 'bottom', leftPct: 44, heightPx: 58, kind: 'grass', baseTilt: -5 },
  { id: 'gc-4', side: 'bottom', leftPct: 50, heightPx: 54, kind: 'grass', baseTilt: 2 },
  { id: 'gc-5', side: 'bottom', leftPct: 56, heightPx: 62, kind: 'marigold', baseTilt: 4 },
  { id: 'gc-6', side: 'bottom', leftPct: 61, heightPx: 68, kind: 'grass', baseTilt: -3 },
  { id: 'gc-7', side: 'bottom', leftPct: 66, heightPx: 78, kind: 'jasmine', baseTilt: 5 },
  // Right border cluster
  { id: 'gr-1', side: 'right', leftPct: 71, heightPx: 102, kind: 'grass', baseTilt: -7 },
  { id: 'gr-2', side: 'right', leftPct: 75, heightPx: 132, kind: 'marigold', baseTilt: 4 },
  { id: 'gr-3', side: 'right', leftPct: 79, heightPx: 155, kind: 'grass', baseTilt: -6 },
  { id: 'gr-4', side: 'right', leftPct: 83, heightPx: 185, kind: 'lotus', baseTilt: 5 },
  { id: 'gr-5', side: 'right', leftPct: 87, heightPx: 162, kind: 'tulsi', baseTilt: -4 },
  { id: 'gr-6', side: 'right', leftPct: 91, heightPx: 222, kind: 'jasmine', baseTilt: 6 },
  { id: 'gr-7', side: 'right', leftPct: 94, heightPx: 198, kind: 'marigold', baseTilt: -5 },
  { id: 'gr-8', side: 'right', leftPct: 97, heightPx: 174, kind: 'grass', baseTilt: 9 }
];

const FloraArtwork: React.FC<{ spec: FloraSpec }> = ({ spec }) => {
  const { kind, heightPx } = spec;
  const w = kind === 'grass' ? 38 : 64;
  if (kind === 'grass') {
    return (
      <svg viewBox="0 0 38 140" width={w} height={heightPx} aria-hidden="true">
        <path
          d="M19 140 C16 98, 12 62, 7 12"
          stroke="#4F6E47"
          strokeWidth="4.2"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M19 140 C20 96, 22 52, 20 2"
          stroke="#6A8D57"
          strokeWidth="4.5"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M19 140 C24 102, 29 66, 34 22"
          stroke="#3E5A38"
          strokeWidth="3.6"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    );
  }

  if (kind === 'tulsi') {
    return (
      <svg viewBox="0 0 64 160" width={w} height={heightPx} aria-hidden="true">
        <path d="M32 160 C32 115, 30 70, 32 16" stroke="#3F5C38" strokeWidth="3.8" fill="none" />
        {[34, 58, 84, 110].map((y, i) => (
          <g key={y} fill={i % 2 === 0 ? '#5F8450' : '#73985F'}>
            <ellipse cx="19" cy={y} rx="14" ry="7" transform={`rotate(-28 19 ${y})`} />
            <ellipse cx="45" cy={y + 4} rx="14" ry="7" transform={`rotate(28 45 ${y + 4})`} />
          </g>
        ))}
        <circle cx="32" cy="14" r="5" fill="#9CB97A" />
      </svg>
    );
  }

  const petalColor =
    kind === 'marigold' ? '#E5A32E' : kind === 'lotus' ? '#E8A7B3' : '#FBF7EE';
  const centerColor = kind === 'marigold' ? '#A35412' : kind === 'lotus' ? '#E2B857' : '#D9AA3C';

  return (
    <svg viewBox="0 0 64 160" width={w} height={heightPx} aria-hidden="true">
      <path d="M32 160 C30 118, 34 72, 32 34" stroke="#4D6E45" strokeWidth="3.8" fill="none" />
      <ellipse cx="18" cy="108" rx="13" ry="6" fill="#5F8450" transform="rotate(-32 18 108)" />
      <ellipse cx="46" cy="96" rx="13" ry="6" fill="#4C6F42" transform="rotate(30 46 96)" />
      <g transform="translate(32, 30)">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <ellipse
            key={deg}
            cx="0"
            cy="-14"
            rx={kind === 'marigold' ? '8' : '6.8'}
            ry={kind === 'marigold' ? '12' : '14'}
            fill={petalColor}
            transform={`rotate(${deg})`}
          />
        ))}
        <circle cx="0" cy="0" r={kind === 'marigold' ? '8.5' : '6.8'} fill={centerColor} />
      </g>
    </svg>
  );
};

const GardenFallbackArtwork: React.FC<{ label: string }> = ({ label }) => (
  <div className="vdr-garden__fallback" role="img" aria-label={label}>
    <img
      src="/images/swami-garden-fallback.webp"
      alt="Sri Venkateswara Swamy framed inside the Vadapalli sanctuary garden"
      width={360}
      height={430}
      loading="lazy"
      decoding="async"
      className="vdr-garden__fallback-img"
    />
  </div>
);

/**
 * Full-width interactive closing garden above the homepage footer.
 * - Lazy-loads an independent cloned Swamy GLB instance only near the viewport
 * - Pauses rendering when offscreen or tab hidden
 * - Keeps Swamy centered, facing forward, and completely still
 * - Nearby flowers & grass lean smoothly away from cursor X/Y + velocity and settle back
 * - Scrollable on touch devices; completely static with prefers-reduced-motion
 */
export const ClosingSwamiGarden: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const floraRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [shouldLoad3D, setShouldLoad3D] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [docVisible, setDocVisible] = useState<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );
  const [webglOk] = useState<boolean>(detectWebGLSupport);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const onVis = () => setDocVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Lazy-load Swamy GLB near viewport & pause rendering when scrolled away
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const loadObs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShouldLoad3D(true);
          loadObs.disconnect();
        }
      },
      { rootMargin: '260px 0px' }
    );

    const viewObs = new IntersectionObserver(
      (entries) => {
        setIsInView(Boolean(entries[0]?.isIntersecting));
      },
      { rootMargin: '120px 0px' }
    );

    loadObs.observe(el);
    viewObs.observe(el);
    return () => {
      loadObs.disconnect();
      viewObs.disconnect();
    };
  }, []);

  // Reference-inspired bounded cursor interaction on flora (grass.js constants: R=clamp(W*0.13,85,180), recovery ~2.2/s)
  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') return;
    const section = sectionRef.current;
    if (!section) return;

    // Touch-primary devices keep natural scrolling with no pointer interception
    const isCoarsePointer =
      window.matchMedia?.('(pointer: coarse)').matches ?? false;
    if (isCoarsePointer) return;

    const state = FLORA_SPECS.map(() => ({ angle: 0, lift: 0 }));
    const pointer = { active: false, x: 0, y: 0, vx: 0, lastX: 0, lastT: 0 };
    let rafId: number | null = null;
    let lastTime = performance.now();

    const startLoop = () => {
      if (rafId !== null) return;
      lastTime = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        const rect = section.getBoundingClientRect();
        const radius = Math.max(85, Math.min(180, rect.width * 0.13));
        const recover = 1 - Math.exp(-dt * 2.2); // Matches grass.js settle rate (~0.45s tau)
        const react = 1 - Math.exp(-dt * 11);

        let moving = pointer.active;

        for (let i = 0; i < FLORA_SPECS.length; i++) {
          const el = floraRefs.current[i];
          if (!el) continue;
          let targetAngle = 0;
          let targetLift = 0;

          if (pointer.active) {
            const itemRect = el.getBoundingClientRect();
            const cx = itemRect.left + itemRect.width * 0.5;
            const cy = itemRect.top + itemRect.height * 0.35;
            const dx = cx - pointer.x;
            const dy = cy - pointer.y;
            const dist = Math.hypot(dx, dy);

            if (dist < radius) {
              const q = dist / radius;
              const falloff = Math.pow(1 - q * q, 2); // Quartic falloff matching grass.js
              const sidePush = dx === 0 ? 0 : Math.sign(dx) * 16;
              const velPush = Math.max(-1, Math.min(1, pointer.vx / 900)) * 20;
              targetAngle = falloff * Math.max(-28, Math.min(28, sidePush + velPush));
              targetLift = -falloff * 9;
            }
          }

          const s = state[i];
          const lerpRate = Math.abs(targetAngle) > Math.abs(s.angle) ? react : recover;
          s.angle += (targetAngle - s.angle) * lerpRate;
          s.lift += (targetLift - s.lift) * lerpRate;

          if (Math.abs(s.angle) > 0.08 || Math.abs(s.lift) > 0.08) {
            moving = true;
          } else if (!pointer.active) {
            s.angle = 0;
            s.lift = 0;
          }

          const baseTilt = FLORA_SPECS[i].baseTilt;
          el.style.transform = `translate3d(0, ${s.lift.toFixed(2)}px, 0) rotate(${(
            baseTilt + s.angle
          ).toFixed(2)}deg)`;
        }

        // Decay velocity smoothly
        pointer.vx *= Math.exp(-dt * 8);

        if (moving) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          rafId = null;
        }
      };
      rafId = window.requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const now = performance.now();
      const dt = Math.max(0.008, (now - (pointer.lastT || now)) / 1000);
      pointer.vx = pointer.active ? (e.clientX - pointer.lastX) / dt : 0;
      pointer.lastX = e.clientX;
      pointer.lastT = now;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      startLoop();
    };

    const onLeave = () => {
      pointer.active = false;
      pointer.vx = 0;
      startLoop();
    };

    section.addEventListener('pointermove', onMove, { passive: true });
    section.addEventListener('pointerleave', onLeave, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      section.removeEventListener('pointermove', onMove);
      section.removeEventListener('pointerleave', onLeave);
    };
  }, [reducedMotion]);

  return (
    <section
      ref={sectionRef}
      id="sacred-garden"
      className="vdr-garden"
      aria-label="Sacred garden featuring Sri Venkateswara Swamy"
      data-testid="closing-swami-garden"
    >
      <div className="vdr-garden__glow" aria-hidden="true" />

      <div className="vdr-garden__heading">
        <span className="vdr-garden__telugu">ఓం నమో వేంకటేశాయ</span>
        <h2 className="vdr-garden__title">Blessed Farewell from Vadapalli</h2>
        <p className="vdr-garden__sub">
          Move your cursor gently through the flowers &amp; tulsi framing the shrine.
        </p>
      </div>

      {/* Centered, stationary Swamy GLB (own camera & scene) with WebP fallback */}
      <div className="vdr-garden__stage">
        {webglOk && shouldLoad3D ? (
          <GardenErrorBoundary
            fallback={
              <GardenFallbackArtwork label="Sri Venkateswara Swamy sacred garden preview" />
            }
          >
            <div className="vdr-garden__canvas-wrap">
              <Canvas
                camera={{ position: [0, 0.25, 4.15], fov: 36, near: 0.1, far: 30 }}
                dpr={[1, 1.5]}
                frameloop={isInView && docVisible ? 'always' : 'never'}
                gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
                style={{ width: '100%', height: '100%', touchAction: 'pan-y' }}
              >
                <ambientLight intensity={1.15} color="#FFFDF5" />
                <directionalLight position={[4, 7, 5]} intensity={1.25} color="#FFF6DC" />
                <directionalLight position={[-4, 4, 2]} intensity={0.45} color="#F5E4BC" />
                <hemisphereLight intensity={0.55} color="#FFF9EE" groundColor="#2E3B28" />
                <Suspense fallback={null}>
                  <ClosingSwamyModel />
                </Suspense>
              </Canvas>
            </div>
          </GardenErrorBoundary>
        ) : (
          <GardenFallbackArtwork label="Sri Venkateswara Swamy sacred garden preview" />
        )}
      </div>

      {/* Bounded Botanical Frame: Left, Right, and low Bottom floor */}
      <div className="vdr-garden__flora" aria-hidden="true">
        {FLORA_SPECS.map((spec, idx) => (
          <div
            key={spec.id}
            ref={(el) => {
              floraRefs.current[idx] = el;
            }}
            className={`vdr-garden__stem vdr-garden__stem--${spec.side}`}
            style={{
              left: `${spec.leftPct}%`,
              transform: `rotate(${spec.baseTilt}deg)`
            }}
            data-flora-kind={spec.kind}
          >
            <FloraArtwork spec={spec} />
          </div>
        ))}
      </div>

      <div className="vdr-garden__turf" aria-hidden="true" />
    </section>
  );
};
