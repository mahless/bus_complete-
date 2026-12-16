import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { History, LogIn, LogOut, Volume2, VolumeX } from 'lucide-react';
import type {
  Category,
  MatchHistoryRecord,
  PlayerProfile,
  PublicRoomState,
  SessionCredentials,
} from './engine/types.ts';
import { BrandLogo } from './components/BrandLogo.tsx';
import { HistoryScreen } from './components/HistoryScreen.tsx';
import { HomeScreen } from './components/HomeScreen.tsx';
import { LobbyScreen } from './components/LobbyScreen.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PlayScreen } from './components/PlayScreen.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { ResultsScreen } from './components/ResultsScreen.tsx';
import { ReviewScreen } from './components/ReviewScreen.tsx';
import {
  ensureCloudUserProfile,
  fetchCloudMatchHistory,
  saveCloudMatchAndStats,
  subscribeCloudUserProfile,
  syncCloudRoomSnapshot,
  updateCloudUserProfile,
  type CloudUserProfile,
} from './services/cloudSync.ts';
import { auth, signInWithGoogle, signOutFromGoogle } from './services/firebase.ts';
import { RealtimeClient, type ConnectionState } from './services/realtimeClient.ts';
import {
  clearActiveSession,
  clearRoundDrafts,
  loadActiveSession,
  loadPlayerProfile,
  loadSoundEnabled,
  saveActiveSession,
  savePlayerProfile,
  saveSoundEnabled,
} from './services/sessionStorage.ts';
import { soundFx } from './services/soundFx.ts';

type AppView = 'home' | 'history' | 'room';

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const [savedSession, setSavedSession] = useState<SessionCredentials | null>(() => loadActiveSession());
  const [activeCreds, setActiveCreds] = useState<SessionCredentials | null>(null);
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [wsState, setWsState] = useState<ConnectionState>('disconnected');
  const [loadingAction, setLoadingAction] = useState<'create' | 'join' | 'resume' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<MatchHistoryRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const enabled = loadSoundEnabled();
    soundFx.setEnabled(enabled);
    return enabled;
  });
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudProfile, setCloudProfile] = useState<CloudUserProfile | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Read optional invite room code from URL (?room=CODE)
  const [initialRoomCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  });

  const prevPhaseRef = useRef<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudUserRef = useRef<User | null>(null);
  const profileRef = useRef<PlayerProfile>(profile);
  const cloudProfileRef = useRef<CloudUserProfile | null>(null);
  const profileSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedMatchKeyRef = useRef<string | null>(null);
  const lastSyncedRoomKeyRef = useRef<string | null>(null);

  profileRef.current = profile;
  cloudProfileRef.current = cloudProfile;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 4000);
  }, []);

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const [localRecords, cloudRecords] = await Promise.all([
        fetch('/api/history')
          .then(async (res) => {
            if (!res.ok) return [] as MatchHistoryRecord[];
            const data = (await res.json()) as { history?: MatchHistoryRecord[] };
            return Array.isArray(data.history) ? data.history : [];
          })
          .catch(() => [] as MatchHistoryRecord[]),
        cloudUserRef.current
          ? fetchCloudMatchHistory(cloudUserRef.current.uid).catch(() => [] as MatchHistoryRecord[])
          : Promise.resolve([] as MatchHistoryRecord[]),
      ]);

      const mergedMap = new Map<string, MatchHistoryRecord>();
      for (const rec of [...cloudRecords, ...localRecords]) {
        const dedupKey = `${rec.roomCode}_${rec.finishedAt}`;
        if (!mergedMap.has(dedupKey)) {
          mergedMap.set(dedupKey, rec);
        }
      }
      const merged = Array.from(mergedMap.values()).sort((a, b) => b.finishedAt - a.finishedAt);
      setHistory(merged);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // Realtime WebSocket Client
  const realtimeRef = useRef<RealtimeClient | null>(null);
  if (!realtimeRef.current) {
    realtimeRef.current = new RealtimeClient({
      onRoomState: (nextRoom, offset) => {
        setRoom(nextRoom);
        setServerOffsetMs(offset);
        setView('room');

        // Sound effects on key phase transitions
        const prev = prevPhaseRef.current;
        if (prev && prev !== nextRoom.phase) {
          if (nextRoom.phase === 'playing') {
            soundFx.playRoundStart();
          } else if (nextRoom.phase === 'finished') {
            soundFx.playVictory();
          }
          if (nextRoom.phase === 'results' || nextRoom.phase === 'finished') {
            if (nextRoom.currentRound) {
              clearRoundDrafts(nextRoom.code, nextRoom.currentRound.roundNumber);
            }
          }
        }
        prevPhaseRef.current = nextRoom.phase;
      },
      onRoundLocked: (info) => {
        soundFx.playAutobusBuzzer();
        if (info.reason === 'autobus_complete' && info.endedByName) {
          showToast(`أوقف «${info.endedByName}» الجولة بضغط أوتوبيس كومبليت!`);
        } else {
          showToast('انتهى الوقت! تم قفل الإجابات والانتقال للمراجعة.');
        }
      },
      onRoomLeft: () => {
        realtimeRef.current?.disconnect();
        clearActiveSession();
        setSavedSession(null);
        setActiveCreds(null);
        setRoom(null);
        prevPhaseRef.current = null;
        setView('home');
      },
      onError: (code, message) => {
        if (code === 'ROOM_NOT_FOUND' || code === 'UNAUTHORIZED') {
          realtimeRef.current?.disconnect();
          clearActiveSession();
          setSavedSession(null);
          setActiveCreds(null);
          setRoom(null);
          setView('home');
          setErrorMessage(message);
        } else {
          showToast(message);
        }
      },
      onConnectionChange: (state) => {
        setWsState(state);
      },
    });
  }

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      realtimeRef.current?.disconnect();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (profileSyncTimerRef.current) clearTimeout(profileSyncTimerRef.current);
    };
  }, []);

  // Firebase Auth listener & Cloud User Profile synchronization
  useEffect(() => {
    let cancelled = false;
    let unsubProfile: (() => void) | null = null;
    let unsubAuth: (() => void) | null = null;

    try {
      unsubAuth = onAuthStateChanged(auth, (user) => {
        cloudUserRef.current = user;
        setCloudUser(user);

        if (unsubProfile) {
          unsubProfile();
          unsubProfile = null;
        }

        if (!user) {
          setCloudProfile(null);
          return;
        }

        const fallbackName = profileRef.current.name.trim() || user.displayName || 'لاعب';
        const fallbackAvatar = profileRef.current.avatarId;

        void ensureCloudUserProfile(user.uid, fallbackName, fallbackAvatar)
          .then((initialProfile) => {
            if (cancelled) return;
            setCloudProfile(initialProfile);

            // Populate local player profile from cloud if local name is blank
            if (!profileRef.current.name.trim() && initialProfile.displayName) {
              const hydrated: PlayerProfile = {
                name: initialProfile.displayName,
                avatarId: initialProfile.avatarId,
              };
              setProfile(hydrated);
              savePlayerProfile(hydrated);
            }

            unsubProfile = subscribeCloudUserProfile(user.uid, (nextProfile) => {
              if (!cancelled) {
                setCloudProfile(nextProfile);
              }
            });
          })
          .catch(() => {
            // Error details already logged via handleFirestoreError
          });
      });
    } catch (error) {
      console.error('Firebase Auth listener initialization failed:', error);
    }

    return () => {
      cancelled = true;
      unsubProfile?.();
      unsubAuth?.();
    };
  }, []);

  // Refresh merged history when auth user changes while viewing history
  useEffect(() => {
    if (view === 'history') {
      void fetchHistory();
    }
  }, [cloudUser, view, fetchHistory]);

  // Sync room status & finished match records to Firestore for signed-in users
  useEffect(() => {
    if (!cloudUser || !room || !activeCreds) return;

    if (
      room.hostId === activeCreds.playerId &&
      (room.phase === 'playing' || room.phase === 'finished')
    ) {
      const syncKey = `${room.code}_${room.phase}_${room.currentRound?.roundNumber ?? room.completedRounds.length}`;
      if (lastSyncedRoomKeyRef.current !== syncKey) {
        lastSyncedRoomKeyRef.current = syncKey;
        void syncCloudRoomSnapshot(cloudUser.uid, room, false).catch(() => {
          // Logged via handleFirestoreError
        });
      }
    }

    if (room.phase === 'finished' && room.completedRounds.length > 0) {
      const lastScoredAt = room.completedRounds[room.completedRounds.length - 1]?.scoredAt ?? 0;
      const matchKey = `${room.code}_${room.completedRounds.length}_${lastScoredAt}`;
      if (savedMatchKeyRef.current !== matchKey) {
        savedMatchKeyRef.current = matchKey;
        void saveCloudMatchAndStats(cloudUser.uid, room, activeCreds.playerId).catch(() => {
          // Logged via handleFirestoreError
        });
      }
    }
  }, [cloudUser, room, activeCreds]);

  // Automatically restore saved active session on page reload (unless joining a different invite link)
  useEffect(() => {
    const existing = loadActiveSession();
    if (!existing) return;
    if (initialRoomCode && initialRoomCode !== existing.roomCode) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(existing.roomCode)}/reconnect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            playerId: existing.playerId,
            sessionToken: existing.sessionToken,
          }),
        });
        if (!res.ok) {
          clearActiveSession();
          if (!cancelled) setSavedSession(null);
          return;
        }
        const data = (await res.json()) as { room: PublicRoomState };
        if (cancelled) return;
        setActiveCreds(existing);
        setRoom(data.room);
        prevPhaseRef.current = data.room.phase;
        setView('room');
        realtimeRef.current?.connect(existing);
      } catch {
        // Keep saved session banner visible for manual retry if server temporarily unreachable
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialRoomCode]);

  // Mirror current UI state on document.body.dataset.state & scroll to top on view/phase change
  useEffect(() => {
    const stateLabel = view === 'room' && room ? room.phase : view;
    document.body.dataset.state = stateLabel;
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [view, room?.phase]);

  const handleProfileChange = (next: PlayerProfile) => {
    setProfile(next);
    savePlayerProfile(next);

    const signedInUser = cloudUserRef.current;
    const trimmed = next.name.trim();
    if (!signedInUser || !trimmed) return;

    const currentCloud = cloudProfileRef.current;
    if (
      currentCloud &&
      currentCloud.displayName === trimmed &&
      currentCloud.avatarId === next.avatarId
    ) {
      return;
    }

    if (profileSyncTimerRef.current) {
      clearTimeout(profileSyncTimerRef.current);
    }
    profileSyncTimerRef.current = setTimeout(() => {
      if (cloudUserRef.current?.uid === signedInUser.uid) {
        void updateCloudUserProfile(signedInUser.uid, trimmed, next.avatarId).catch(() => {
          // Logged via handleFirestoreError
        });
      }
    }, 1500);
  };

  const handleSignIn = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      showToast('تم تسجيل الدخول ومزامنة ملفك السحابي!');
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        showToast('تعذر تسجيل الدخول عبر Google، حاول مجددًا.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await signOutFromGoogle();
      showToast('تم تسجيل الخروج بنجاح.');
    } catch {
      showToast('تعذر تسجيل الخروج، حاول مجددًا.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateRoom = async (totalRounds: number) => {
    const trimmedName = profile.name.trim();
    if (!trimmedName) {
      setErrorMessage('يرجى إدخال اسمك أولًا.');
      return;
    }
    setLoadingAction('create');
    setErrorMessage(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: trimmedName,
          avatarId: profile.avatarId,
          totalRounds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'تعذر إنشاء الغرفة، حاول مجددًا.');
        return;
      }
      const creds: SessionCredentials = {
        roomCode: data.room.code,
        playerId: data.playerId,
        sessionToken: data.sessionToken,
      };
      saveActiveSession(creds);
      setSavedSession(creds);
      setActiveCreds(creds);
      setRoom(data.room);
      prevPhaseRef.current = data.room.phase;
      setView('room');
      realtimeRef.current?.connect(creds);

      if (cloudUserRef.current) {
        lastSyncedRoomKeyRef.current = `${data.room.code}_lobby_0`;
        void syncCloudRoomSnapshot(cloudUserRef.current.uid, data.room, true).catch(() => {
          // Logged via handleFirestoreError
        });
      }
    } catch {
      setErrorMessage('تعذر الاتصال بالخادم، تحقق من اتصال الإنترنت.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleJoinRoom = async (code: string) => {
    const trimmedName = profile.name.trim();
    const cleanCode = code.trim().toUpperCase();
    if (!trimmedName) {
      setErrorMessage('يرجى إدخال اسمك أولًا.');
      return;
    }
    if (!cleanCode) {
      setErrorMessage('أدخل رمز الغرفة للانضمام.');
      return;
    }
    setLoadingAction('join');
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: trimmedName,
          avatarId: profile.avatarId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'تعذر الانضمام إلى الغرفة.');
        return;
      }
      const creds: SessionCredentials = {
        roomCode: data.room.code,
        playerId: data.playerId,
        sessionToken: data.sessionToken,
      };
      saveActiveSession(creds);
      setSavedSession(creds);
      setActiveCreds(creds);
      setRoom(data.room);
      prevPhaseRef.current = data.room.phase;
      setView('room');
      realtimeRef.current?.connect(creds);
      // Clean ?room= param from URL bar once joined
      if (window.location.search) {
        window.history.replaceState({}, '', '/');
      }
    } catch {
      setErrorMessage('تعذر الاتصال بالخادم، تحقق من اتصال الإنترنت.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleResumeSession = async () => {
    if (!savedSession) return;
    setLoadingAction('resume');
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(savedSession.roomCode)}/reconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerId: savedSession.playerId,
          sessionToken: savedSession.sessionToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        clearActiveSession();
        setSavedSession(null);
        setErrorMessage(data.error || 'انتهت هذه الجلسة.');
        return;
      }
      setActiveCreds(savedSession);
      setRoom(data.room);
      prevPhaseRef.current = data.room.phase;
      setView('room');
      realtimeRef.current?.connect(savedSession);
    } catch {
      setErrorMessage('تعذر استعادة الجلسة، حاول مجددًا.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleDismissSession = () => {
    clearActiveSession();
    setSavedSession(null);
  };

  const handleLeaveRoom = () => {
    realtimeRef.current?.leaveRoom();
    // Fallback local cleanup if socket is temporarily disconnected
    setTimeout(() => {
      if (wsState !== 'connected') {
        realtimeRef.current?.disconnect();
        clearActiveSession();
        setSavedSession(null);
        setActiveCreds(null);
        setRoom(null);
        setView('home');
      }
    }, 350);
  };

  const handleOpenHistory = () => {
    setView('history');
    void fetchHistory();
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    soundFx.setEnabled(next);
    saveSoundEnabled(next);
  };

  const handleUpdateSettings = (payload: { totalRounds?: number; categories?: Category[] }) => {
    realtimeRef.current?.updateSettings(payload);
  };

  return (
    <div className="min-h-screen bg-canvas-grid flex flex-col">
      {/* Compact 3-Zone Top Bar (<= 56px height) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 border-b border-[#0F1D36]/12">
        <div className="mx-auto w-full max-w-6xl h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand Logo */}
          <BrandLogo
            onClick={() => {
              if (view === 'history') setView(room ? 'room' : 'home');
            }}
          />

          {/* Zone 2: Concise Navigation or Room Context */}
          <nav aria-label="التنقل الرئيسي" className="hidden sm:flex items-center gap-6 text-sm font-bold text-slate-600">
            {view !== 'room' ? (
              <>
                <button
                  type="button"
                  onClick={() => setView('home')}
                  className={`min-h-[40px] whitespace-nowrap shrink-0 transition-colors ${
                    view === 'home'
                      ? 'text-[#1D4ED8] underline underline-offset-8 decoration-2'
                      : 'hover:text-[#0F1D36]'
                  }`}
                >
                  الرئيسية
                </button>
                <button
                  type="button"
                  onClick={handleOpenHistory}
                  className={`min-h-[40px] whitespace-nowrap shrink-0 transition-colors ${
                    view === 'history'
                      ? 'text-[#1D4ED8] underline underline-offset-8 decoration-2'
                      : 'hover:text-[#0F1D36]'
                  }`}
                >
                  سجل النتائج
                </button>
              </>
            ) : (
              room && (
                <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-600 whitespace-nowrap">
                  <span>غرفة</span>
                  <span className="font-mono-num font-bold text-[#0F1D36]">{room.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {room.players.length} {room.players.length === 1 ? 'لاعب' : 'لاعبين'}
                  </span>
                </div>
              )
            )}
          </nav>

          {/* Zone 3: Compact Utility Controls */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {view !== 'room' && (
              <button
                type="button"
                onClick={handleOpenHistory}
                aria-label="عرض سجل النتائج والإحصائيات"
                className="sm:hidden inline-flex items-center justify-center min-h-[38px] min-w-[36px] rounded-xl text-[#0F1D36] hover:bg-slate-100"
              >
                <History className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={soundEnabled ? 'كتم المؤثرات الصوتية' : 'تفعيل المؤثرات الصوتية'}
              aria-pressed={soundEnabled}
              className="inline-flex items-center justify-center min-h-[38px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl text-[#0F1D36] hover:bg-slate-100 transition-colors"
            >
              {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5 text-slate-400" />}
            </button>

            {!cloudUser ? (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                aria-label="تسجيل الدخول بحساب Google"
                className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3.5 rounded-xl border border-[#1D4ED8]/25 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>دخول</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1 shrink-0">
                <span className="hidden md:inline max-w-[110px] truncate text-xs font-bold text-[#0F1D36]">
                  {cloudProfile?.displayName || cloudUser.displayName || 'حسابي'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={authBusy}
                  aria-label="تسجيل الخروج"
                  title="تسجيل الخروج"
                  className="inline-flex items-center justify-center min-h-[38px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl text-slate-600 hover:bg-slate-100 hover:text-red-700 transition-colors disabled:opacity-60"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}

            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Non-intrusive Event Toast anchored at bottom clear of headings */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-md w-[calc(100%-2rem)] rounded-2xl bg-[#0F1D36] text-white px-4 py-3 text-center text-sm font-bold shadow-xl border border-amber-400/50"
        >
          {toastMessage}
        </div>
      )}

      {/* Main Active Screen */}
      <main className="flex-1 flex flex-col">
        {(view === 'home' || (view === 'room' && (!room || !activeCreds))) && (
          <HomeScreen
            profile={profile}
            onProfileChange={handleProfileChange}
            initialRoomCode={initialRoomCode}
            savedSession={savedSession}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onResumeSession={handleResumeSession}
            onDismissSession={handleDismissSession}
            loadingAction={loadingAction}
            errorMessage={errorMessage}
            onClearError={() => setErrorMessage(null)}
          />
        )}

        {view === 'history' && (
          <HistoryScreen
            history={history}
            loading={historyLoading}
            isSignedIn={Boolean(cloudUser)}
            cloudProfile={cloudProfile}
            onSignIn={() => void handleSignIn()}
            onRefresh={() => void fetchHistory()}
            onBackHome={() => setView(room ? 'room' : 'home')}
          />
        )}

        {view === 'room' && room && activeCreds && (
          <>
            {room.phase === 'lobby' && (
              <LobbyScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                onToggleReady={() => realtimeRef.current?.toggleReady()}
                onUpdateSettings={handleUpdateSettings}
                onStartRound={() => realtimeRef.current?.startRound()}
                onLeaveRoom={handleLeaveRoom}
              />
            )}

            {room.phase === 'playing' && (
              <PlayScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                serverOffsetMs={serverOffsetMs}
                onSyncAnswers={(answers) => realtimeRef.current?.syncAnswers(answers)}
                onTriggerAutobus={(answers) => realtimeRef.current?.triggerAutobusComplete(answers)}
              />
            )}

            {room.phase === 'reviewing' && (
              <ReviewScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                onCastVote={(answerKey, approve) => realtimeRef.current?.castVote(answerKey, approve)}
                onFinalizeVoting={() => realtimeRef.current?.finalizeVoting()}
              />
            )}

            {(room.phase === 'results' || room.phase === 'finished') && (
              <ResultsScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                onNextRound={() => realtimeRef.current?.nextRound()}
                onPlayAgain={() => realtimeRef.current?.playAgain()}
                onLeaveRoom={handleLeaveRoom}
                onOpenHistory={handleOpenHistory}
              />
            )}
          </>
        )}
      </main>

      <OfflineIndicator wsState={wsState} inRoom={view === 'room'} />
    </div>
  );
}
