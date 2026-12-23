'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Megaphone, Volume2, VolumeX, WifiOff } from 'lucide-react';
import type { DisplayView } from '@queueless/shared';
import { api, errorMessage } from '@/lib/api';

function clockTime(d: Date): string {
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
}

function clockDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export default function DisplayScreenPage() {
  const params = useParams();
  const publicDisplayId = String(params.publicDisplayId);
  const [now, setNow] = useState(() => new Date());
  const [soundOn, setSoundOn] = useState(false);
  const lastAnnouncementRef = useRef<string | null>(null);
  const soundOnRef = useRef(false);

  const viewQuery = useQuery({
    queryKey: ['public-display', publicDisplayId],
    queryFn: () => api<DisplayView>(`/public/displays/${encodeURIComponent(publicDisplayId)}`, { auth: false, org: false }),
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
    retry: 1,
  });

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const beat = () => {
      void api(`/public/displays/${encodeURIComponent(publicDisplayId)}/heartbeat`, { method: 'POST', auth: false, org: false, body: {} }).catch(() => undefined);
    };
    beat();
    const t = setInterval(beat, 30000);
    return () => clearInterval(t);
  }, [publicDisplayId]);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  const view = viewQuery.data;

  useEffect(() => {
    if (!view || !view.audioEnabled || !view.announcement) return;
    const stamp = `${view.announcement.tokenNumber}:${view.announcement.at}`;
    if (lastAnnouncementRef.current === stamp) return;
    lastAnnouncementRef.current = stamp;
    if (!soundOnRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const counter = view.announcement.counterName ? `, please proceed to ${view.announcement.counterName}` : ', please proceed to the counter';
    const utterance = new SpeechSynthesisUtterance(`Token ${view.announcement.tokenNumber.split('').join(' ')}${counter}`);
    utterance.rate = 0.95;
    utterance.volume = 1;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, [view]);

  const enableSound = useCallback(() => {
    setSoundOn((prev) => {
      const next = !prev;
      if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      return next;
    });
  }, []);

  if (viewQuery.isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#070B14] text-white">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-white" />
        <p className="text-lg font-medium text-white/60">Connecting to display...</p>
      </div>
    );
  }

  if (viewQuery.isError || !view) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#070B14] px-8 text-center text-white">
        <WifiOff className="h-12 w-12 text-rose-400" />
        <h1 className="text-3xl font-bold">Display offline</h1>
        <p className="max-w-lg text-white/60">{errorMessage(viewQuery.error) || 'This display is not configured or has been disabled.'}</p>
        <p className="text-sm text-white/40">Retrying automatically every few seconds. Check the display link in Dashboard → Displays.</p>
      </div>
    );
  }

  const light = view.theme === 'light';
  const brand = view.brandColor || '#635BFF';
  const bg = light ? '#F4F6FB' : '#070B14';
  const fg = light ? '#0B1220' : '#FFFFFF';
  const muted = light ? 'rgba(11,18,32,0.55)' : 'rgba(255,255,255,0.55)';
  const panel = light ? '#FFFFFF' : 'rgba(255,255,255,0.05)';
  const panelBorder = light ? 'rgba(11,18,32,0.08)' : 'rgba(255,255,255,0.10)';
  const layout = view.layout ?? 'CLASSIC';
  const nowServing = view.nowServing ?? [];
  const nextTokens = view.nextTokens ?? [];
  const announcement = view.announcement;

  const statusColor = view.queueStatus === 'OPEN' ? '#34D399' : view.queueStatus === 'PAUSED' ? '#FBBF24' : '#94A3B8';
  const statusLabel = view.queueStatus === 'OPEN' ? 'Now accepting tokens' : view.queueStatus === 'PAUSED' ? 'Queue temporarily paused' : 'Queue closed';

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden" style={{ background: bg, color: fg }}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px]" style={{ background: `radial-gradient(ellipse at 50% -10%, ${brand}55, transparent 65%)` }} />

      <header className="relative flex items-center justify-between gap-6 px-8 py-6 lg:px-12">
        <div className="flex min-w-0 items-center gap-4">
          {view.organizationLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={view.organizationLogoUrl} alt={view.organizationName} className="h-14 w-14 rounded-2xl bg-white object-cover p-1 lg:h-16 lg:w-16" />
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-black text-white lg:h-16 lg:w-16" style={{ background: brand }}>{view.organizationName.slice(0, 1).toUpperCase()}</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-lg font-bold lg:text-2xl">{view.organizationName}</p>
            <p className="truncate text-sm lg:text-base" style={{ color: muted }}>{view.branchName} · {view.queueName}{view.serviceName && view.serviceName !== view.queueName ? ` · ${view.serviceName}` : ''}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-5">
          <span className="hidden items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold sm:inline-flex" style={{ background: `color-mix(in srgb, ${statusColor} 16%, transparent)`, color: statusColor }}>
            <span className="h-2.5 w-2.5 animate-pulse rounded-full" style={{ background: statusColor }} /> {statusLabel}
          </span>
          <div className="text-right">
            <p className="text-2xl font-black tabular-nums tracking-tight lg:text-4xl">{clockTime(now)}</p>
            <p className="text-xs lg:text-sm" style={{ color: muted }}>{clockDate(now)}</p>
          </div>
        </div>
      </header>

      {announcement && (
        <div className="relative mx-8 mb-4 flex items-center justify-center gap-3 rounded-2xl px-6 py-3 text-center lg:mx-12" style={{ background: `${brand}22`, border: `1px solid ${brand}55` }}>
          <Megaphone className="h-5 w-5 shrink-0 lg:h-6 lg:w-6" style={{ color: brand }} />
          <p className="text-lg font-bold lg:text-2xl">
            Token <span style={{ color: brand }}>{announcement.tokenNumber}</span>{announcement.counterName ? <> please proceed to <span style={{ color: brand }}>{announcement.counterName}</span></> : ' please proceed to the counter'}
          </p>
        </div>
      )}

      <main className="relative flex flex-1 flex-col gap-6 px-8 pb-6 lg:gap-8 lg:px-12">
        {layout === 'CLASSIC' && (
          <div className="grid flex-1 gap-6 lg:grid-cols-5">
            <section className="flex flex-col rounded-3xl p-6 lg:col-span-3 lg:p-8" style={{ background: panel, border: `1px solid ${panelBorder}` }}>
              <h2 className="text-sm font-black uppercase tracking-[0.25em]" style={{ color: muted }}>Now serving</h2>
              {nowServing.length === 0 ? (
                <div className="flex flex-1 items-center justify-center py-10 text-center">
                  <p className="text-3xl font-bold lg:text-4xl" style={{ color: muted }}>No one is being served right now</p>
                </div>
              ) : (
                <div className="mt-4 grid flex-1 content-center gap-4 sm:grid-cols-2">
                  {nowServing.slice(0, 6).map((t) => (
                    <div key={`${t.tokenNumber}-${t.counterName ?? ''}`} className="flex flex-col items-center justify-center rounded-2xl px-5 py-6 text-center" style={{ background: `linear-gradient(160deg, ${brand}33, ${brand}11)`, border: `1.5px solid ${brand}66` }}>
                      <p className="text-6xl font-black leading-none tracking-tight lg:text-7xl" style={{ color: light ? brand : '#FFFFFF' }}>{t.tokenNumber}</p>
                      <p className="mt-3 text-lg font-bold lg:text-2xl">{t.counterName ?? (t.status === 'CALLED' ? 'Please proceed' : 'Being served')}</p>
                      <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: muted }}>{t.status === 'CALLED' ? 'Called' : 'Serving'}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="flex flex-col rounded-3xl p-6 lg:col-span-2 lg:p-8" style={{ background: panel, border: `1px solid ${panelBorder}` }}>
              <h2 className="text-sm font-black uppercase tracking-[0.25em]" style={{ color: muted }}>Up next</h2>
              {nextTokens.length === 0 ? (
                <div className="flex flex-1 items-center justify-center py-10"><p className="text-2xl font-semibold" style={{ color: muted }}>Queue is empty</p></div>
              ) : (
                <ol className="mt-4 flex-1 space-y-2.5">
                  {nextTokens.slice(0, Math.max(view.showNextCount, 5)).map((token, i) => (
                    <li key={`${token}-${i}`} className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: i === 0 ? `${brand}22` : light ? 'rgba(11,18,32,0.035)' : 'rgba(255,255,255,0.04)' }}>
                      <span className="flex items-center gap-3">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-black" style={{ background: i === 0 ? brand : light ? 'rgba(11,18,32,0.08)' : 'rgba(255,255,255,0.10)', color: i === 0 ? '#fff' : muted }}>{i + 1}</span>
                        <span className="text-3xl font-extrabold tracking-tight lg:text-4xl">{token}</span>
                      </span>
                      {i === 0 && <span className="text-xs font-bold uppercase tracking-widest" style={{ color: brand }}>Next</span>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}

        {layout === 'GRID' && (
          <>
            <section className="flex-1 rounded-3xl p-6 lg:p-8" style={{ background: panel, border: `1px solid ${panelBorder}` }}>
              <h2 className="text-sm font-black uppercase tracking-[0.25em]" style={{ color: muted }}>Now serving</h2>
              {nowServing.length === 0 ? (
                <div className="flex h-full items-center justify-center py-10"><p className="text-3xl font-bold lg:text-4xl" style={{ color: muted }}>No one is being served right now</p></div>
              ) : (
                <div className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
                  {nowServing.slice(0, 8).map((t) => (
                    <div key={`${t.tokenNumber}-${t.counterName ?? ''}`} className="flex flex-col items-center justify-center rounded-2xl px-4 py-7 text-center" style={{ background: `linear-gradient(160deg, ${brand}33, ${brand}11)`, border: `1.5px solid ${brand}66` }}>
                      <p className="text-5xl font-black leading-none tracking-tight xl:text-6xl" style={{ color: light ? brand : '#FFFFFF' }}>{t.tokenNumber}</p>
                      <p className="mt-2.5 text-base font-bold lg:text-xl">{t.counterName ?? (t.status === 'CALLED' ? 'Please proceed' : 'Being served')}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="rounded-3xl p-5 lg:p-6" style={{ background: panel, border: `1px solid ${panelBorder}` }}>
              <h2 className="text-xs font-black uppercase tracking-[0.25em]" style={{ color: muted }}>Up next</h2>
              {nextTokens.length === 0 ? (
                <p className="mt-3 text-xl font-semibold" style={{ color: muted }}>Queue is empty</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-3">
                  {nextTokens.slice(0, Math.max(view.showNextCount, 5)).map((token, i) => (
                    <span key={`${token}-${i}`} className="rounded-xl px-5 py-2.5 text-2xl font-extrabold tracking-tight lg:text-3xl" style={{ background: i === 0 ? `${brand}28` : light ? 'rgba(11,18,32,0.05)' : 'rgba(255,255,255,0.05)', border: `1px solid ${panelBorder}` }}>{token}</span>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {layout === 'COMPACT' && (
          <div className="grid flex-1 gap-6 lg:grid-cols-2">
            <section className="rounded-3xl p-5 lg:p-6" style={{ background: panel, border: `1px solid ${panelBorder}` }}>
              <h2 className="text-sm font-black uppercase tracking-[0.25em]" style={{ color: muted }}>Now serving</h2>
              {nowServing.length === 0 ? (
                <p className="py-10 text-center text-2xl font-bold" style={{ color: muted }}>No one is being served right now</p>
              ) : (
                <table className="mt-4 w-full">
                  <tbody>
                    {nowServing.slice(0, 10).map((t) => (
                      <tr key={`${t.tokenNumber}-${t.counterName ?? ''}`} style={{ borderTop: `1px solid ${panelBorder}` }}>
                        <td className="py-3 text-4xl font-black tracking-tight lg:text-5xl" style={{ color: light ? brand : '#FFFFFF' }}>{t.tokenNumber}</td>
                        <td className="py-3 text-right text-lg font-bold lg:text-2xl">{t.counterName ?? (t.status === 'CALLED' ? 'Please proceed' : 'Being served')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section className="rounded-3xl p-5 lg:p-6" style={{ background: panel, border: `1px solid ${panelBorder}` }}>
              <h2 className="text-sm font-black uppercase tracking-[0.25em]" style={{ color: muted }}>Up next</h2>
              {nextTokens.length === 0 ? (
                <p className="py-10 text-center text-2xl font-bold" style={{ color: muted }}>Queue is empty</p>
              ) : (
                <ul className="mt-4 grid grid-cols-2 gap-x-6 sm:grid-cols-3">
                  {nextTokens.slice(0, Math.max(view.showNextCount, 5)).map((token, i) => (
                    <li key={`${token}-${i}`} className="flex items-baseline justify-between py-2.5" style={{ borderTop: `1px solid ${panelBorder}` }}>
                      <span className="text-xs font-bold" style={{ color: muted }}>#{i + 1}</span>
                      <span className="text-3xl font-extrabold tracking-tight lg:text-4xl">{token}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </main>

      <footer className="relative flex items-center justify-between gap-4 px-8 pb-5 text-xs lg:px-12" style={{ color: muted }}>
        <span>{view.displayName} · Updated {new Date(view.lastUpdatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · Powered by QueueLess</span>
        <div className="flex items-center gap-2">
          {view.audioEnabled && (
            <button onClick={enableSound} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition hover:opacity-80" style={{ background: panel, border: `1px solid ${panelBorder}`, color: fg }} >
              {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />} {soundOn ? 'Voice announcements on' : 'Enable voice announcements'}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
