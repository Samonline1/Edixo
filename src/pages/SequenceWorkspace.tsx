import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import YouTube from 'react-youtube';
import { ArrowLeft, Play, Pause, FileText, Upload, ExternalLink, Plus, Trash2, Volume2, VolumeX, X, PanelRightClose, PanelRightOpen, Pencil } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import type { ClipProject, ClipItem } from '../types';
import { disableYoutubeCaptions } from '../utils';
import ScriptingPanel from '../components/ScriptingPanel';

import { set, get } from 'idb-keyval';

const SequenceMediaSlot = React.memo(({
  clip,
  isActive,
  isPrewarming,
  isCountingDown,
  isPlaying,
  isMuted,
  onBuffering
}: {
  clip: ClipItem;
  isActive: boolean;
  isPrewarming: boolean;
  isCountingDown: boolean;
  isPlaying: boolean;
  isMuted: boolean;
  onBuffering: (b: boolean) => void;
}) => {
  const ytRef = useRef<any>(null);
  const isPreloadedRef = useRef(false);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const isPrewarmingRef = useRef(isPrewarming);
  isPrewarmingRef.current = isPrewarming;
  const wasPrewarmingRef = useRef(false);
  const wasCountingDownResumeRef = useRef(false);
  const [isPlayerPlaying, setIsPlayerPlaying] = useState(false);

  // Report buffering when becoming active if not yet ready, and clear on deactivate/unmount
  useEffect(() => {
    if (!isActive) {
      setIsPlayerPlaying(false);
      wasCountingDownResumeRef.current = false;
      onBuffering(false);
    }
    return () => {
      if (isActiveRef.current) onBuffering(false);
    };
  }, [isActive, onBuffering]);

  // Sync play/pause/mute whenever active state, prewarm state, countdown, playback, or mute changes
  useEffect(() => {
    try {
      const player = ytRef.current;
      if (!player || typeof player.playVideo !== 'function') return;

      if (isActive) {
        if (isCountingDown) {
          // Resuming from pause: seek back 5s and play muted behind the 5s countdown overlay
          player.mute();
          if (!wasCountingDownResumeRef.current) {
            wasCountingDownResumeRef.current = true;
            const cur = typeof player.getCurrentTime === 'function' ? player.getCurrentTime() : (clip.startTime || 0);
            player.seekTo(Math.max(0, cur - 5), true);
          }
          player.playVideo();
        } else {
          wasCountingDownResumeRef.current = false;
          if (isMuted) player.mute();
          else player.unMute();

          if (isPlaying) {
            player.playVideo();
          } else {
            player.pauseVideo();
          }
        }
        wasPrewarmingRef.current = false;
      } else if (isPrewarming) {
        wasCountingDownResumeRef.current = false;
        player.mute();
        if (!wasPrewarmingRef.current) {
          wasPrewarmingRef.current = true;
          player.seekTo(clip.startTime || 0, true);
        }
        player.playVideo();
      } else {
        wasPrewarmingRef.current = false;
        wasCountingDownResumeRef.current = false;
        if (isPreloadedRef.current) {
          player.mute();
          player.pauseVideo();
          player.seekTo(clip.startTime || 0, true);
        }
      }
    } catch (err) {
      console.warn('YouTube sync error prevented crash:', err);
    }
  }, [isActive, isPrewarming, isCountingDown, isPlaying, isMuted, clip.startTime]);

  if (clip.type === 'video') {
    const hideYoutubeOverlay = (isPlaying || isCountingDown) && !isPlayerPlaying;
    return (
      <div className="w-full h-full relative overflow-hidden bg-black">
        <div className={`w-full h-full pointer-events-none transition-opacity duration-150 ${hideYoutubeOverlay ? 'opacity-0' : 'opacity-100'}`}>
          <YouTube
            videoId={clip.youtubeId}
            opts={{
              width: '100%',
              height: '100%',
              playerVars: {
                autoplay: 0,
                controls: 0,
                disablekb: 1,
                modestbranding: 1,
                rel: 0,
                cc_load_policy: 0,
                iv_load_policy: 3,
                fs: 0,
                playsinline: 1,
                start: clip.startTime || 0,
                ...(clip.endTime ? { end: clip.endTime } : {})
              }
            }}
            onReady={(e) => {
              ytRef.current = e.target;
              disableYoutubeCaptions(e.target);
              try {
                e.target.mute();
                e.target.seekTo(clip.startTime || 0, true);
                if (isActiveRef.current && isPlaying) {
                  if (!isMuted) e.target.unMute();
                  e.target.playVideo();
                } else if (isPrewarmingRef.current) {
                  wasPrewarmingRef.current = true;
                  e.target.playVideo();
                } else {
                  // Pre-buffer the first frame silently in the background
                  e.target.playVideo();
                }
              } catch (err) {
                console.warn('YouTube onReady error:', err);
              }
            }}
            onStateChange={(e) => {
              if (e.data === 1) {
                disableYoutubeCaptions(e.target);
              }
              // If inactive and not prewarming, pause & rewind after initial pre-buffer
              if (!isActiveRef.current && !isPrewarmingRef.current) {
                if (e.data === 1 && !isPreloadedRef.current) {
                  isPreloadedRef.current = true;
                  try {
                    e.target.pauseVideo();
                    e.target.seekTo(clip.startTime || 0, true);
                  } catch {}
                }
                return;
              }

              // If prewarming in background, keep playing silently and mark preloaded
              if (isPrewarmingRef.current && !isActiveRef.current) {
                if (e.data === 1) {
                  isPreloadedRef.current = true;
                  setIsPlayerPlaying(true);
                }
                return;
              }

              // Active clip state: 1 = PLAYING, 3 = BUFFERING, 2 = PAUSED, 0 = ENDED
              if (e.data === 1) {
                isPreloadedRef.current = true;
                setIsPlayerPlaying(true);
                onBuffering(false);
              } else if (e.data === 3) {
                setIsPlayerPlaying(false);
                onBuffering(true);
              } else if (e.data === 2 || e.data === 5 || e.data === 0) {
                setIsPlayerPlaying(false);
                onBuffering(false);
              }
            }}
            onError={() => {
              if (isActiveRef.current) onBuffering(false);
            }}
            className="w-full h-full"
            iframeClassName="w-full h-full pointer-events-none"
          />
        </div>
      </div>
    );
  }

  if (clip.type === 'image') {
    return (
      <img
        src={clip.url}
        onLoad={() => { if (isActiveRef.current) onBuffering(false); }}
        className="w-full h-full object-cover"
        alt={clip.title || 'Asset'}
      />
    );
  }

  if (clip.type === 'article') {
    return (
      <div className="w-full h-full bg-white relative">
        <iframe src={clip.url} className="w-full h-full border-none" sandbox="allow-same-origin allow-scripts" />
        <div className="absolute bottom-4 right-4 bg-black/80 text-white p-3 rounded-lg flex items-center gap-3">
          <span className="text-sm">Refusing to connect?</span>
          <a href={clip.url} target="_blank" rel="noreferrer" className="bg-purple-600 px-3 py-1.5 rounded font-bold text-xs uppercase flex items-center gap-2">
            <ExternalLink size={14} /> Open
          </a>
        </div>
      </div>
    );
  }

  return null;
});

export default function SequenceWorkspace() {
  const { projectId } = useParams<{ projectId: string }>();
  
  // Project & Clips
  const [project, setProject] = useState<ClipProject | null>(null);
  const [projectClips, setProjectClips] = useState<ClipItem[]>([]);
  
  // Audio State
  const [audioFileUrl, setAudioFileUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isVideoMuted, setIsVideoMuted] = useState(true);
  
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const animationRef = useRef<number | null>(null);
  const virtualStartPerfRef = useRef<number>(0);
  const virtualStartOffsetRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(0);
  currentTimeRef.current = currentTime;
  const [isBuffering, setIsBuffering] = useState(false);
  const isBufferingRef = useRef(false);
  isBufferingRef.current = isBuffering;

  const handleBuffering = useCallback((b: boolean) => {
    setIsBuffering(b);
  }, []);

  interface SeqPoint {
    id: string;
    timeStr: string;
    clipIndex: number; // 0-based
  }

  const [sequencePoints, setSequencePoints] = useState<SeqPoint[]>(() => {
    // Lazy initialize to prevent overwriting with defaults
    const id = window.location.pathname.split('/').pop();
    const saved = localStorage.getItem(`yt_seq_points_${id}`);
    if (saved) return JSON.parse(saved);
    return [{ id: uuidv4(), timeStr: "0:00", clipIndex: 0 }];
  });

  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);
  const [rightPanelTab, setRightPanelTab] = useState<'sequence' | 'scripting'>('sequence');

  const [activeClipIndex, setActiveClipIndex] = useState<number | null>(null);

  useEffect(() => {
    const projects = JSON.parse(localStorage.getItem('yt_sequence_projects') || '[]');
    const p = projects.find((x: any) => x.id === projectId);
    if (p) setProject(p);

    const allClips = JSON.parse(localStorage.getItem('yt_sequence_clips') || '[]');
    setProjectClips(allClips.filter((c: any) => c.projectId === projectId));
    
    // Load audio from indexedDB
    if (projectId) {
      get(`yt_seq_audio_${projectId}`).then((blob: Blob | undefined) => {
         if (blob) {
            const url = URL.createObjectURL(blob);
            setAudioFileUrl(url);
         }
      });
    }
  }, [projectId]);

  // Save script
  useEffect(() => {
    if (projectId) {
      localStorage.setItem(`yt_seq_points_${projectId}`, JSON.stringify(sequencePoints));
    }
  }, [sequencePoints, projectId]);

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const url = URL.createObjectURL(file);
      setAudioFileUrl(url);
      setIsPlaying(false);
      setCurrentTime(0);
      
      // Save to IDB
      if (projectId) {
        await set(`yt_seq_audio_${projectId}`, file);
      }
    }
  };

  const [countdown, setCountdown] = useState<number | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);

  const togglePlay = () => {
    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
    } else {
      if (!audioFileUrl && currentTimeRef.current >= effectiveDuration) {
        setCurrentTime(0);
        currentTimeRef.current = 0;
      }
      if (isEditMode) {
        // Edit mode: play/resume immediately without 5s countdown
        setCountdown(null);
        if (audioFileUrl && audioRef.current) {
          audioRef.current.play();
        } else {
          virtualStartPerfRef.current = performance.now();
          virtualStartOffsetRef.current = currentTimeRef.current;
        }
        setIsPlaying(true);
        return;
      }
      // Normal mode: start 5s countdown
      if (countdown !== null) return;
      setCountdown(5);
    }
  };

  const toggleVideoMute = () => {
    setIsVideoMuted(prev => !prev);
  };

  useEffect(() => {
    if (countdown === null) return;
    if (countdown > 0) {
      const t = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(t);
    } else {
      // Countdown finished
      setCountdown(null);
      if (audioFileUrl && audioRef.current) {
        audioRef.current.play();
      } else {
        virtualStartPerfRef.current = performance.now();
        virtualStartOffsetRef.current = currentTimeRef.current;
      }
      setIsPlaying(true);
    }
  }, [countdown, audioFileUrl]);

  // Buffering lock: freeze audio & virtual timeline clock while active clip is buffering
  useEffect(() => {
    if (!isPlaying) return;
    if (isBuffering) {
      if (audioFileUrl && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      virtualStartOffsetRef.current = currentTimeRef.current;
    } else {
      if (audioFileUrl && audioRef.current && audioRef.current.paused) {
        audioRef.current.play().catch(() => {});
      }
      virtualStartPerfRef.current = performance.now();
      virtualStartOffsetRef.current = currentTimeRef.current;
    }
  }, [isBuffering, isPlaying, audioFileUrl]);

  const parseTime = (str: string) => {
    const parts = str.split(':').map(Number);
    if (parts.some(isNaN)) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return parts[0];
  };

  const formatSecs = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const handleTimeScrub = (index: number, e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startStr = sequencePoints[index].timeStr;
    const startSecs = parseTime(startStr);

    const handleMove = (moveEvent: PointerEvent) => {
      const deltaY = startY - moveEvent.clientY;
      const diff = Math.floor(deltaY / 4); // 4px per second
      const newSecs = Math.max(0, startSecs + diff);
      
      setSequencePoints(prev => {
        const newPoints = [...prev];
        newPoints[index].timeStr = formatSecs(newSecs);
        return newPoints;
      });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const [addCheckpointData, setAddCheckpointData] = useState<{ time: number } | null>(null);
  const [addCheckpointClipIndex, setAddCheckpointClipIndex] = useState(0);

  const handleTimelineDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (effectiveDuration === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const clickTime = (x / rect.width) * effectiveDuration;
    
    setAddCheckpointData({ time: clickTime });
    setAddCheckpointClipIndex(0);
  };

  const checkpoints = useMemo(() => {
    const points: { time: number; clipIndex: number }[] = [];
    
    for (const pt of sequencePoints) {
      if (!pt.timeStr) continue;
      const t = parseTime(pt.timeStr);
      const idx = pt.clipIndex;
      if (!isNaN(t) && !isNaN(idx) && idx >= 0 && idx < projectClips.length) {
        points.push({ time: t, clipIndex: idx });
      }
    }
    
    return points.sort((a, b) => a.time - b.time);
  }, [sequencePoints, projectClips]);

  const effectiveDuration = useMemo(() => {
    if (audioFileUrl) return duration;
    let maxEnd = 60;
    for (const pt of checkpoints) {
      const clip = projectClips[pt.clipIndex];
      const clipLen = clip && clip.endTime > clip.startTime ? (clip.endTime - clip.startTime) : (clip?.zoomDuration || 15);
      maxEnd = Math.max(maxEnd, pt.time + clipLen);
    }
    return maxEnd;
  }, [audioFileUrl, duration, checkpoints, projectClips]);

  const updateLoop = () => {
    if (isBufferingRef.current) {
      animationRef.current = requestAnimationFrame(updateLoop);
      return;
    }

    let t = currentTimeRef.current;
    if (audioFileUrl && audioRef.current) {
      t = audioRef.current.currentTime;
    } else {
      t = virtualStartOffsetRef.current + (performance.now() - virtualStartPerfRef.current) / 1000;
      if (t >= effectiveDuration) {
        setCurrentTime(effectiveDuration);
        setIsPlaying(false);
        return;
      }
    }

    setCurrentTime(t);

    // Determine active clip based on checkpoints
    let newActiveIndex = null;
    for (let i = checkpoints.length - 1; i >= 0; i--) {
      if (t >= checkpoints[i].time) {
        newActiveIndex = checkpoints[i].clipIndex;
        break;
      }
    }

    setActiveClipIndex(newActiveIndex);
    animationRef.current = requestAnimationFrame(updateLoop);
  };

  useEffect(() => {
    if (isPlaying) {
      animationRef.current = requestAnimationFrame(updateLoop);
    } else if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
    }
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [isPlaying, checkpoints, audioFileUrl, effectiveDuration]);

  const activeClip = activeClipIndex !== null ? projectClips[activeClipIndex] : null;

  const prewarmClipIndex = useMemo(() => {
    // Pre-play the very first upcoming clip during the 3-second countdown
    if (countdown !== null) {
      const targetPt = [...checkpoints].reverse().find(pt => currentTime >= pt.time) || checkpoints[0];
      return targetPt ? targetPt.clipIndex : null;
    }
    if (!isPlaying) return null;
    // Play the next clip muted in the background during the last 5 seconds before its checkpoint
    const nextPt = checkpoints.find(pt => pt.time > currentTime && pt.time - currentTime <= 5);
    if (nextPt && nextPt.clipIndex !== activeClipIndex) {
      return nextPt.clipIndex;
    }
    return null;
  }, [countdown, isPlaying, checkpoints, currentTime, activeClipIndex]);

  if (!project) return <div className="p-10 text-white bg-[#121212] min-h-screen">Loading...</div>;

  return (
    <div className="flex flex-col h-[100dvh] bg-[#121212] text-white font-sans overflow-hidden">
      
      {/* HEADER */}
      <header className="h-14 bg-[#181818] border-b border-white/5 flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <Link to="/sequence-studio" className="text-neutral-400 hover:text-white transition">
            <ArrowLeft size={18} />
          </Link>
          <span className="font-bold text-sm text-purple-400">Sequence Studio: <span className="text-white font-normal">{project.name}</span></span>
        </div>
        <div className="flex items-center h-full">
           {isRightPanelOpen && (
             <div className="flex h-full items-center mr-4 border-r border-white/5 pr-4">
               <button 
                 className={`h-full px-6 text-xs font-bold tracking-wider uppercase transition border-b-2 flex items-center ${rightPanelTab === 'sequence' ? 'text-purple-400 border-purple-500 bg-purple-500/5' : 'text-neutral-500 border-transparent hover:text-neutral-300'}`}
                 onClick={() => setRightPanelTab('sequence')}
               >
                 Sequence
               </button>
               <button 
                 className={`h-full px-6 text-xs font-bold tracking-wider uppercase transition border-b-2 flex items-center ${rightPanelTab === 'scripting' ? 'text-purple-400 border-purple-500 bg-purple-500/5' : 'text-neutral-500 border-transparent hover:text-neutral-300'}`}
                 onClick={() => setRightPanelTab('scripting')}
               >
                 Scripting
               </button>
             </div>
           )}
           <button 
             onClick={() => setIsRightPanelOpen(!isRightPanelOpen)}
             className="text-neutral-400 hover:text-white p-2 transition"
             title="Toggle Right Panel"
           >
             {isRightPanelOpen ? <PanelRightClose size={20} /> : <PanelRightOpen size={20} />}
           </button>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <div className="flex flex-1 min-h-0">
        
        {/* BIG CANVAS (Left) */}
        <div className="flex-1 bg-black relative flex flex-col items-center justify-center overflow-hidden">
          {projectClips.map((clip, idx) => {
            const isActive = idx === activeClipIndex;
            const isPrewarming = !isActive && idx === prewarmClipIndex;
            return (
              <div
                key={clip.id}
                className={`absolute inset-0 w-full h-full transition-opacity duration-75 ${
                  isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                }`}
              >
                <SequenceMediaSlot
                  clip={clip}
                  isActive={isActive}
                  isPrewarming={isPrewarming}
                  isCountingDown={countdown !== null}
                  isPlaying={isActive ? isPlaying : isPrewarming}
                  isMuted={isVideoMuted}
                  onBuffering={handleBuffering}
                />
              </div>
            );
          })}

          {!activeClip && (
            <div className="text-neutral-600 flex flex-col items-center relative z-20">
               <Play size={64} className="mb-4 opacity-50" />
               <p className="text-xl">Waiting for sequence trigger...</p>
            </div>
          )}

          {activeClip?.type === 'video' && (
            <button 
              onClick={toggleVideoMute}
              className="absolute bottom-4 left-4 z-40 bg-black/60 hover:bg-black/80 text-white p-2.5 rounded-full backdrop-blur transition shadow-lg"
              title={isVideoMuted ? "Unmute Video" : "Mute Video"}
            >
              {isVideoMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
          )}

          {isPlaying && isBuffering && (
            <div className="absolute top-4 right-4 z-40 bg-black/75 border border-purple-500/40 text-purple-300 px-3 py-1.5 rounded-full text-xs font-mono flex items-center gap-2 backdrop-blur-md">
              <span className="w-2 h-2 rounded-full bg-purple-400 animate-ping" />
              Buffering... Timer paused
            </div>
          )}

          {/* COUNTDOWN OVERLAY */}
          {countdown !== null && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
               <span className="text-9xl font-bold text-purple-500 animate-pulse drop-shadow-[0_0_40px_rgba(168,85,247,0.6)]">
                 {countdown > 0 ? countdown : "GO!"}
               </span>
            </div>
          )}
        </div>

        {/* RIGHT PANEL: CLIPS & SCRIPT */}
        {isRightPanelOpen && (
        <div className="w-80 bg-[#181818] border-l border-white/5 flex flex-col shrink-0">

           {rightPanelTab === 'sequence' ? (
             <>
               {/* Clips List */}
               <div className="h-1/2 flex flex-col border-b border-white/5">
                  <div className="p-3 border-b border-white/5 bg-[#202020]">
                     <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400">Project Assets ({projectClips.length})</h3>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2 space-y-2 custom-scrollbar">
                    {projectClips.map((clip, idx) => (
                      <div key={clip.id} className={`p-2 rounded-lg flex items-center gap-3 ${activeClipIndex === idx ? 'bg-purple-500/20 ring-1 ring-purple-500' : 'bg-[#242424]'}`}>
                        <div className="w-6 h-6 rounded bg-black flex items-center justify-center font-mono text-xs font-bold text-neutral-400 shrink-0">
                          {idx + 1}
                        </div>
                        <div className="w-10 h-10 rounded bg-black overflow-hidden shrink-0">
                           {clip.type === 'image' ? (
                             <img src={clip.url} className="w-full h-full object-cover opacity-70" />
                           ) : clip.type === 'video' ? (
                             <img src={`https://img.youtube.com/vi/${clip.youtubeId}/mqdefault.jpg`} className="w-full h-full object-cover opacity-70" />
                           ) : (
                             <div className="w-full h-full flex items-center justify-center"><FileText size={16} className="text-neutral-500"/></div>
                           )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate text-white">{clip.title}</p>
                          <p className="text-[10px] text-neutral-500 truncate uppercase">{clip.type || 'video'}</p>
                        </div>
                      </div>
                    ))}
                  </div>
               </div>

               {/* Sequence Timeline Area */}
               <div className="h-1/2 flex flex-col">
                  <div className="p-3 border-b border-white/5 bg-[#202020] flex items-center justify-between gap-2">
                     <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400">Timeline</h3>
                        <p className="text-[10px] text-neutral-500 mt-0.5 font-mono">Map timestamps to clips</p>
                     </div>
                     <div className="flex items-center gap-1.5">
                       <button
                         onClick={() => setIsEditMode(prev => !prev)}
                         className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1 transition border ${
                           isEditMode
                             ? 'bg-purple-600 text-white border-purple-500 shadow-sm shadow-purple-500/30'
                             : 'bg-[#2a2a2a] text-neutral-400 border-white/5 hover:text-white'
                         }`}
                         title="Edit Mode: Play/Pause immediately without 5s countdown"
                       >
                         <Pencil size={12} />
                         Edit
                       </button>
                       <button 
                         onClick={() => setSequencePoints([...sequencePoints, { id: uuidv4(), timeStr: "0:00", clipIndex: 0 }])}
                         className="p-1.5 bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 rounded transition"
                       >
                         <Plus size={16} />
                       </button>
                     </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
                     {sequencePoints.map((pt, i) => (
                        <div key={pt.id} className="flex items-center gap-3 bg-[#1a1a1a] hover:bg-[#222222] px-3 py-2 rounded-lg border border-white/5 group transition-colors">
                           <input 
                             type="text" 
                             value={pt.timeStr}
                             onChange={e => {
                               const newPoints = [...sequencePoints];
                               newPoints[i].timeStr = e.target.value;
                               setSequencePoints(newPoints);
                             }}
                             onPointerDown={e => handleTimeScrub(i, e)}
                             className="w-12 bg-transparent text-xs font-mono text-purple-400 font-bold text-center outline-none cursor-ns-resize hover:text-purple-300 transition-colors"
                             placeholder="0:00"
                             title="Drag up/down to adjust time"
                           />
                           <div className="w-[1px] h-4 bg-white/10 shrink-0" />
                           <select
                             value={pt.clipIndex}
                             onChange={e => {
                               const newPoints = [...sequencePoints];
                               newPoints[i].clipIndex = parseInt(e.target.value, 10);
                               setSequencePoints(newPoints);
                             }}
                             className="flex-1 bg-transparent text-xs outline-none text-neutral-300 font-medium cursor-pointer truncate"
                           >
                             {projectClips.map((c, idx) => (
                                <option key={c.id} value={idx} className="bg-[#1e1e1e] text-white">{idx + 1}. {c.title}</option>
                             ))}
                           </select>
                           <button 
                             onClick={() => setSequencePoints(sequencePoints.filter(p => p.id !== pt.id))}
                             className="text-neutral-500 hover:text-red-400 transition p-1 opacity-0 group-hover:opacity-100 shrink-0"
                             title="Remove point"
                           >
                             <Trash2 size={14} />
                           </button>
                        </div>
                     ))}
                     {sequencePoints.length === 0 && (
                        <p className="text-xs text-neutral-500 text-center mt-4">No sequence points added.</p>
                     )}
                  </div>
               </div>
             </>
           ) : (
             <ScriptingPanel identifier={projectId!} accentColor="purple" />
           )}
        </div>
        )}
      </div>

      {/* BOTTOM AUDIO TIMELINE */}
      <div className="h-24 bg-[#141414] border-t border-white/5 flex items-center px-6 gap-6 shrink-0 z-20 shadow-[0_-10px_30px_rgba(0,0,0,0.5)]">
         
         <button 
           onClick={togglePlay}
           className="w-12 h-12 rounded-full bg-purple-600 hover:bg-purple-500 flex items-center justify-center transition shrink-0"
         >
           {isPlaying ? <Pause size={20} fill="white" /> : <Play size={20} fill="white" className="ml-1" />}
         </button>

         <div className="flex-1 flex flex-col justify-center gap-1 relative h-full">
           
           {/* Markers Row */}
           <div className="relative w-full h-6">
             {checkpoints.map((pt, i) => {
               if (effectiveDuration === 0) return null;
               const left = (pt.time / effectiveDuration) * 100;
               return (
                 <div 
                   key={i} 
                   className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center pointer-events-none z-10" 
                   style={{ left: `${left}%` }} 
                 >
                   <div 
                     className="w-[18px] h-[18px] sm:w-5 sm:h-5 rounded-full bg-[#181818] border border-purple-500/80 text-[9px] sm:text-[10px] text-purple-300 font-bold flex items-center justify-center shadow-md shadow-purple-500/20" 
                     title={`Asset ${pt.clipIndex + 1}: ${projectClips[pt.clipIndex]?.title || ''} at ${formatSecs(pt.time)}`}
                   >
                     {pt.clipIndex + 1}
                   </div>
                   {/* Small connector line */}
                   <div className="w-[1px] h-1.5 bg-purple-500/50 mt-0.5" />
                 </div>
               );
             })}
           </div>

           {/* Timeline Scrub Row */}
           <div 
             className="relative w-full h-6 flex items-center group cursor-pointer"
             onDoubleClick={handleTimelineDoubleClick}
             title="Double click to add a checkpoint"
           >
             {/* Progress Background */}
             <div className="absolute top-1/2 -translate-y-1/2 left-0 right-0 h-1.5 sm:h-2 bg-[#2a2a2a] rounded-full overflow-hidden pointer-events-none">
                <div className="absolute top-0 left-0 h-full bg-purple-500" style={{ width: `${effectiveDuration > 0 ? (currentTime / effectiveDuration) * 100 : 0}%` }} />
             </div>
             
             {/* Range Input for Dragging/Seeking */}
             <input 
               type="range"
               min={0}
               max={effectiveDuration || 100}
               step="0.1"
               value={currentTime}
               onChange={e => {
                 const t = Number(e.target.value);
                 setCurrentTime(t);
                 if (audioFileUrl && audioRef.current) {
                   audioRef.current.currentTime = t;
                 } else {
                   virtualStartOffsetRef.current = t;
                   virtualStartPerfRef.current = performance.now();
                 }
               }}
               className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
             />
           </div>

           <div className="flex justify-between text-[10px] sm:text-xs text-neutral-400 font-mono mt-0.5">
              <span>{formatSecs(currentTime)}</span>
              <span>{formatSecs(effectiveDuration)}</span>
           </div>
         </div>

         <div className="shrink-0 flex items-center gap-4 border-l border-white/10 pl-6">
            <label className="flex items-center gap-2 bg-[#242424] hover:bg-[#2a2a2a] px-4 py-2 rounded-lg cursor-pointer text-sm font-medium transition">
              <Upload size={16} className="text-purple-400" />
              {audioFileUrl ? "Change Audio" : "Upload Audio"}
              <input type="file" accept="audio/*" onChange={handleAudioUpload} className="hidden" />
            </label>
            
            {audioFileUrl && (
              <audio 
                ref={audioRef} 
                src={audioFileUrl} 
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
                onEnded={() => setIsPlaying(false)}
                className="hidden" 
              />
            )}
         </div>

      </div>

      {/* ADD CHECKPOINT MODAL */}
      {addCheckpointData && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <div className="bg-[#1e1e1e] p-6 rounded-2xl w-full max-w-sm shadow-2xl border border-white/10 flex flex-col">
             <div className="flex justify-between items-center mb-6">
                <h2 className="text-lg font-bold text-white">Add Checkpoint</h2>
                <button onClick={() => setAddCheckpointData(null)} className="text-neutral-500 hover:text-white transition">
                  <X size={20} />
                </button>
             </div>
             
             <div className="space-y-4">
                <div>
                   <label className="text-xs text-neutral-400 font-bold uppercase tracking-wider mb-1 block">Timestamp</label>
                   <div className="bg-[#141414] border border-white/10 px-3 py-2 rounded text-purple-400 font-mono">
                      {formatSecs(addCheckpointData.time)}
                   </div>
                </div>
                
                <div>
                   <label className="text-xs text-neutral-400 font-bold uppercase tracking-wider mb-1 block">Select Asset</label>
                   <select
                     value={addCheckpointClipIndex}
                     onChange={e => setAddCheckpointClipIndex(parseInt(e.target.value, 10))}
                     className="w-full bg-[#141414] border border-white/10 px-3 py-2 rounded text-sm outline-none focus:border-purple-500 text-white cursor-pointer"
                   >
                     {projectClips.length === 0 && <option value={0}>No clips available</option>}
                     {projectClips.map((c, idx) => (
                        <option key={c.id} value={idx}>{idx + 1}. {c.title}</option>
                     ))}
                   </select>
                </div>
                
                <button 
                  onClick={() => {
                    const newPt: SeqPoint = {
                       id: uuidv4(),
                       timeStr: formatSecs(addCheckpointData.time),
                       clipIndex: addCheckpointClipIndex
                    };
                    setSequencePoints(prev => [...prev, newPt]);
                    setAddCheckpointData(null);
                  }}
                  className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-2.5 rounded-lg transition mt-2"
                >
                  Add Checkpoint
                </button>
             </div>
          </div>
        </div>
      )}

    </div>
  );
}
