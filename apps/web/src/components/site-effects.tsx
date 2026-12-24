'use client';

import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import GlassSurfaceSource from './react-bits/GlassSurface';
import GlowCursorSource from './react-bits/GlowCursor';

type EffectProps = Record<string, unknown> & {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
};

const GlassSurface = GlassSurfaceSource as unknown as ComponentType<EffectProps>;
const GlowCursor = GlowCursorSource as unknown as ComponentType<EffectProps>;

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);

  return matches;
}

export function SiteGlowCursor() {
  const enabled = useMediaQuery('(min-width: 768px)');
  if (!enabled) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60]">
      <GlowCursor
        color="#4F7CFF"
        secondaryColor="#3565F2"
        intensity={1.15}
        trailWidth={2.6}
        linger={1.35}
        glow={1.15}
        hotspot={0.75}
        clickBurst
        quality="high"
        theme="dark"
        className="h-full w-full"
      />
    </div>
  );
}

export function FooterGlowCursor() {
  const enabled = useMediaQuery('(max-width: 767px)');
  if (!enabled) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      <GlowCursor
        color="#4F7CFF"
        secondaryColor="#3565F2"
        intensity={1.1}
        trailWidth={2.2}
        linger={1.2}
        glow={1.05}
        hotspot={0.65}
        clickBurst
        quality="medium"
        theme="dark"
        className="h-full w-full"
      />
    </div>
  );
}

export function MobileFooterSurface({ children }: { children: ReactNode }) {
  return (
    <GlassSurface
      width="100%"
      height="auto"
      borderRadius={24}
      tint="#16264A"
      tintOpacity={0.78}
      frost={16}
      refraction={1}
      depth={22}
      zoom={1}
      dispersion={0.15}
      shine={1.35}
      lightAngle={315}
      shadow={0.55}
      saturation={1.2}
      brightness={1.12}
      elasticity={0.8}
      interactive={false}
      followPointer
      intro={false}
      className="w-full border border-white/15"
    >
      {children}
    </GlassSurface>
  );
}
