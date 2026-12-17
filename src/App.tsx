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
  getGuardState,
  useMobileBackNavigation,
  useRegisterBackOverlay,
} from './hooks/useMobileBackNavigation.ts';
import { apiJson, warmUpServer } from './services/apiClient.ts';
import {
  ensureCloudUserProfile,
  fetchCloudMatchHistory,
  saveCloudMatchAndStats,
  subscribeCloudUserProfile,
  syncCloudRoomSnapshot,
  updateCloudUserProfile,
  type CloudUserProfile,
} from './services/cloudSync.ts';
import {
  auth,
  completeGoogleRedirectSignIn,
  formatFirebaseAuthError,
  isAuthCancellationError,
  signInWithGoogle,
  signOutFromGoogle,
} from './services/firebase.ts';
import { FirestoreRoomClient } from './services/firestoreRoomClient.ts';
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

type PendingCloudAction =
  | { type: 'create'; totalRounds: number }
  | { type: 'join'; code: string };

const PENDING_CLOUD_ACTION_KEY = 'autobus_pending_cloud_action_v1';

function savePendingCloudAction(action: PendingCloudAction): void {
  try {
    localStorage.setItem(
      PENDING_CLOUD_ACTION_KEY,
      JSON.stringify({ ...action, expiresAt: Date.now() + 5 * 60_000 }),
    );
  } catch {
    // Ignore storage failures
  }
}

function consumePendingCloudAction(): PendingCloudAction | null {
  try {
    const raw = localStorage.getItem(PENDING_CLOUD_ACTION_KEY);
    if (!raw) return null;
    localStorage.removeItem(PENDING_CLOUD_ACTION_KEY);
    const parsed = JSON.parse(raw) as Partial<PendingCloudAction> & { expiresAt?: number };
    if (typeof parsed.expiresAt === 'number' && parsed.expiresAt < Date.now()) {
      return null;
    }
    if (parsed.type === 'create' && typeof parsed.totalRounds === 'number') {
      return { type: 'create', totalRounds: parsed.totalRounds };
    }
    if (parsed.type === 'join' && typeof parsed.code === 'string' && parsed.code) {
      return { type: 'join', code: parsed.code };
    }
    return null;
  } catch {
    return null;
  }
}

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
  const [errorNeedsRefresh, setErrorNeedsRefresh] = useState(false);
  const [errorNeedsSignIn, setErrorNeedsSignIn] = useState(false);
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
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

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

  const showToast = useCallback((msg: string, durationMs = 4000) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), durationMs);
  }, []);

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const [localRecords, cloudRecords] = await Promise.all([
        apiJson<{ history?: MatchHistoryRecord[] }>('/api/history', { method: 'GET' }, 1)
          .then((res) => (res.ok && Array.isArray(res.data.history) ? res.data.history : []))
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

  const transportRef = useRef<'ws' | 'firestore'>('ws');
  const pendingCloudActionRef = useRef<
    { type: 'create'; totalRounds: number } | { type: 'join'; code: string } | null
  >(null);

  const sharedRoomCallbacks = {
    onRoomState: (nextRoom: PublicRoomState, offset: number) => {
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
    onRoundLocked: (info: {
      roundNumber?: number;
      reason: 'autobus_complete' | 'timeout';
      endedByPlayerId: string | null;
      endedByName: string | null;
    }) => {
      soundFx.playAutobusBuzzer();
      if (info.reason === 'autobus_complete' && info.endedByName) {
        showToast(`أوقف «${info.endedByName}» الجولة بضغط أوتوبيس كومبليت!`);
      } else {
        showToast('انتهى الوقت! تم قفل الإجابات والانتقال للمراجعة.');
      }
    },
    onRoomLeft: () => {
      realtimeRef.current?.disconnect();
      firestoreRoomRef.current?.disconnect();
      clearActiveSession();
      setSavedSession(null);
      setActiveCreds(null);
      setRoom(null);
      prevPhaseRef.current = null;
      setView('home');
    },
    onError: (code: string, message: string) => {
      if (code === 'ROOM_NOT_FOUND' || code === 'UNAUTHORIZED') {
        realtimeRef.current?.disconnect();
        firestoreRoomRef.current?.disconnect();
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
    onConnectionChange: (state: ConnectionState) => {
      setWsState(state);
    },
  };

  // Realtime WebSocket Client & Direct Firestore Multiplayer Client
  const realtimeRef = useRef<RealtimeClient | null>(null);
  if (!realtimeRef.current) {
    realtimeRef.current = new RealtimeClient(sharedRoomCallbacks);
  }
  const firestoreRoomRef = useRef<FirestoreRoomClient | null>(null);
  if (!firestoreRoomRef.current) {
    firestoreRoomRef.current = new FirestoreRoomClient(sharedRoomCallbacks);
  }

  const getActiveClient = () =>
    transportRef.current === 'firestore' ? firestoreRoomRef.current : realtimeRef.current;

  // Wake up backend server on boot (helpful for installed PWAs & cold starts) and cleanup on unmount
  useEffect(() => {
    warmUpServer();
    return () => {
      realtimeRef.current?.disconnect();
      firestoreRoomRef.current?.disconnect();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (profileSyncTimerRef.current) clearTimeout(profileSyncTimerRef.current);
    };
  }, []);

  // Firebase Auth listener & Cloud User Profile synchronization
  useEffect(() => {
    let cancelled = false;
    let unsubProfile: (() => void) | null = null;
    let unsubAuth: (() => void) | null = null;

    // Complete Google Sign-In redirect result when returning to an installed PWA
    void completeGoogleRedirectSignIn()
      .then((result) => {
        if (cancelled) return;
        if (result?.user) {
          showToast('تم تسجيل الدخول ومزامنة ملفك السحابي!');
        }
      })
      .catch((error: unknown) => {
        if (cancelled || isAuthCancellationError(error)) return;
        const msg = formatFirebaseAuthError(error);
        setErrorMessage(msg);
        setErrorNeedsSignIn(false);
        showToast(msg);
      });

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

        // If user just returned from a PWA Google Sign-In redirect with a pending room action, resume it automatically
        const resumedAction = consumePendingCloudAction();
        if (resumedAction && !cancelled) {
          const trimmedName = (profileRef.current.name.trim() || user.displayName || 'لاعب').slice(0, 24);
          setErrorMessage(null);
          setErrorNeedsSignIn(false);
          setErrorNeedsRefresh(false);
          if (resumedAction.type === 'create') {
            setLoadingAction('create');
            void createRoomViaFirestore(user, trimmedName, resumedAction.totalRounds)
              .catch(() => {
                setErrorMessage('تعذر إنشاء الغرفة السحابية، حاول مجددًا.');
              })
              .finally(() => {
                setLoadingAction(null);
              });
          } else if (resumedAction.type === 'join') {
            setLoadingAction('join');
            void joinRoomViaFirestore(user, trimmedName, resumedAction.code)
              .catch(() => {
                setErrorMessage('تعذر الانضمام إلى الغرفة السحابية، حاول مجددًا.');
              })
              .finally(() => {
                setLoadingAction(null);
              });
          }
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
      if (existing.transport === 'firestore') {
        if (!cloudUser) return;
        const fsRes = await firestoreRoomRef.current?.reconnectRoom({
          uid: cloudUser.uid,
          code: existing.roomCode,
        });
        if (cancelled) return;
        if (!fsRes || !fsRes.ok) {
          clearActiveSession();
          setSavedSession(null);
          return;
        }
        transportRef.current = 'firestore';
        setActiveCreds(existing);
        setRoom(fsRes.room);
        prevPhaseRef.current = fsRes.room.phase;
        setView('room');
        firestoreRoomRef.current?.connect(existing.roomCode, cloudUser.uid);
        return;
      }

      const result = await apiJson<{ room: PublicRoomState }>(
        `/api/rooms/${encodeURIComponent(existing.roomCode)}/reconnect`,
        {
          method: 'POST',
          body: JSON.stringify({
            playerId: existing.playerId,
            sessionToken: existing.sessionToken,
          }),
        },
        1,
      );
      if (cancelled) return;
      if (!result.ok) {
        if (result.status === 401 || result.status === 404) {
          clearActiveSession();
          setSavedSession(null);
        }
        return;
      }
      transportRef.current = 'ws';
      setActiveCreds(existing);
      setRoom(result.data.room);
      prevPhaseRef.current = result.data.room.phase;
      setView('room');
      realtimeRef.current?.connect(existing);
    })();

    return () => {
      cancelled = true;
    };
  }, [initialRoomCode, cloudUser]);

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
      const outcome = await signInWithGoogle();
      if (!outcome.redirected) {
        setErrorMessage(null);
        setErrorNeedsSignIn(false);
        showToast('تم تسجيل الدخول ومزامنة ملفك السحابي!');
      }
    } catch (error: unknown) {
      if (!isAuthCancellationError(error)) {
        const msg = formatFirebaseAuthError(error);
        if (view === 'home') {
          setErrorMessage(msg);
          setErrorNeedsSignIn(false);
        }
        showToast(msg);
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

  const isBackendUnavailable = (res: { ok: false; status: number; error: string; needsRefresh?: boolean }) =>
    Boolean(
      res.needsRefresh ||
        res.status === 0 ||
        res.status === 404 ||
        res.status === 405 ||
        res.status >= 500 ||
        res.error === 'حدث خطأ من الخادم، حاول مجددًا.',
    );

  const createRoomViaFirestore = async (user: User, trimmedName: string, totalRounds: number) => {
    if (!firestoreRoomRef.current) return;
    const fsRes = await firestoreRoomRef.current.createRoom({
      uid: user.uid,
      playerName: trimmedName,
      avatarId: profileRef.current.avatarId,
      totalRounds,
    });
    if (!fsRes.ok) {
      setErrorMessage(fsRes.error);
      return;
    }
    const creds: SessionCredentials = {
      roomCode: fsRes.room.code,
      playerId: user.uid,
      sessionToken: user.uid,
      transport: 'firestore',
    };
    transportRef.current = 'firestore';
    saveActiveSession(creds);
    setSavedSession(creds);
    setActiveCreds(creds);
    setRoom(fsRes.room);
    prevPhaseRef.current = fsRes.room.phase;
    setView('room');
    firestoreRoomRef.current.connect(fsRes.room.code, user.uid);
  };

  const joinRoomViaFirestore = async (user: User, trimmedName: string, cleanCode: string) => {
    if (!firestoreRoomRef.current) return;
    const fsRes = await firestoreRoomRef.current.joinRoom({
      uid: user.uid,
      code: cleanCode,
      playerName: trimmedName,
      avatarId: profileRef.current.avatarId,
    });
    if (!fsRes.ok) {
      setErrorMessage(fsRes.error);
      return;
    }
    const creds: SessionCredentials = {
      roomCode: fsRes.room.code,
      playerId: user.uid,
      sessionToken: user.uid,
      transport: 'firestore',
    };
    transportRef.current = 'firestore';
    saveActiveSession(creds);
    setSavedSession(creds);
    setActiveCreds(creds);
    setRoom(fsRes.room);
    prevPhaseRef.current = fsRes.room.phase;
    setView('room');
    firestoreRoomRef.current.connect(fsRes.room.code, user.uid);
    if (window.location.search) {
      window.history.replaceState(getGuardState(), '', '/');
    }
  };

  const handleSignInAndContinue = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    let user: User | null = null;
    try {
      const outcome = await signInWithGoogle(() => {
        if (pendingCloudActionRef.current) {
          savePendingCloudAction(pendingCloudActionRef.current);
        }
      });
      if (outcome.redirected) {
        return;
      }
      user = outcome.credential.user;
    } catch (error: unknown) {
      if (!isAuthCancellationError(error)) {
        const msg = formatFirebaseAuthError(error);
        setErrorMessage(msg);
        setErrorNeedsSignIn(false);
        showToast(msg);
      }
      setAuthBusy(false);
      return;
    } finally {
      setAuthBusy(false);
    }

    if (!user) return;
    cloudUserRef.current = user;
    setCloudUser(user);
    setErrorMessage(null);
    setErrorNeedsSignIn(false);
    setErrorNeedsRefresh(false);

    const pending = pendingCloudActionRef.current;
    pendingCloudActionRef.current = null;
    const trimmedName = (profileRef.current.name.trim() || user.displayName || 'لاعب').slice(0, 24);

    if (pending?.type === 'create') {
      setLoadingAction('create');
      try {
        await createRoomViaFirestore(user, trimmedName, pending.totalRounds);
      } catch {
        setErrorMessage('تعذر إنشاء الغرفة السحابية بعد تسجيل الدخول، حاول مجددًا.');
      } finally {
        setLoadingAction(null);
      }
    } else if (pending?.type === 'join') {
      setLoadingAction('join');
      try {
        await joinRoomViaFirestore(user, trimmedName, pending.code);
      } catch {
        setErrorMessage('تعذر الانضمام إلى الغرفة السحابية بعد تسجيل الدخول، حاول مجددًا.');
      } finally {
        setLoadingAction(null);
      }
    } else {
      showToast('تم تسجيل الدخول ومزامنة ملفك السحابي!');
    }
  };

  const handleCreateRoom = async (totalRounds: number) => {
    const trimmedName = profile.name.trim();
    if (!trimmedName) {
      setErrorMessage('يرجى إدخال اسمك أولًا.');
      setErrorNeedsRefresh(false);
      setErrorNeedsSignIn(false);
      return;
    }
    setLoadingAction('create');
    setErrorMessage(null);
    setErrorNeedsRefresh(false);
    setErrorNeedsSignIn(false);
    try {
      const result = await apiJson<{
        room: PublicRoomState;
        playerId: string;
        sessionToken: string;
      }>(
        '/api/rooms',
        {
          method: 'POST',
          body: JSON.stringify({
            playerName: trimmedName,
            avatarId: profile.avatarId,
            totalRounds,
          }),
        },
        1,
      );
      if (!result.ok) {
        if (isBackendUnavailable(result)) {
          if (cloudUserRef.current) {
            await createRoomViaFirestore(cloudUserRef.current, trimmedName, totalRounds);
            return;
          }
          pendingCloudActionRef.current = { type: 'create', totalRounds };
          setErrorMessage('سجّل الدخول بحساب Google لإنشاء الغرفة واللعب المباشر عبر السحابة.');
          setErrorNeedsSignIn(true);
          return;
        }
        setErrorMessage(result.error);
        setErrorNeedsRefresh(Boolean(result.needsRefresh));
        return;
      }
      const { data } = result;
      const creds: SessionCredentials = {
        roomCode: data.room.code,
        playerId: data.playerId,
        sessionToken: data.sessionToken,
        transport: 'ws',
      };
      transportRef.current = 'ws';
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
      setErrorMessage('تعذر إنشاء الغرفة، حاول مجددًا.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleJoinRoom = async (code: string) => {
    const trimmedName = profile.name.trim();
    const cleanCode = code.trim().toUpperCase();
    if (!trimmedName) {
      setErrorMessage('يرجى إدخال اسمك أولًا.');
      setErrorNeedsRefresh(false);
      setErrorNeedsSignIn(false);
      return;
    }
    if (!cleanCode) {
      setErrorMessage('أدخل رمز الغرفة للانضمام.');
      setErrorNeedsRefresh(false);
      setErrorNeedsSignIn(false);
      return;
    }
    setLoadingAction('join');
    setErrorMessage(null);
    setErrorNeedsRefresh(false);
    setErrorNeedsSignIn(false);
    try {
      const result = await apiJson<{
        room: PublicRoomState;
        playerId: string;
        sessionToken: string;
      }>(
        `/api/rooms/${encodeURIComponent(cleanCode)}/join`,
        {
          method: 'POST',
          body: JSON.stringify({
            playerName: trimmedName,
            avatarId: profile.avatarId,
          }),
        },
        1,
      );
      if (!result.ok) {
        // Also check Firestore live rooms if backend is unavailable OR room wasn't found on Express
        if (isBackendUnavailable(result)) {
          if (cloudUserRef.current) {
            await joinRoomViaFirestore(cloudUserRef.current, trimmedName, cleanCode);
            return;
          }
          if (result.status !== 404 || result.needsRefresh || result.error === 'حدث خطأ من الخادم، حاول مجددًا.') {
            pendingCloudActionRef.current = { type: 'join', code: cleanCode };
            setErrorMessage('سجّل الدخول بحساب Google للانضمام إلى الغرفة عبر السحابة.');
            setErrorNeedsSignIn(true);
            return;
          }
        }
        setErrorMessage(result.error);
        setErrorNeedsRefresh(Boolean(result.needsRefresh));
        return;
      }
      const { data } = result;
      const creds: SessionCredentials = {
        roomCode: data.room.code,
        playerId: data.playerId,
        sessionToken: data.sessionToken,
        transport: 'ws',
      };
      transportRef.current = 'ws';
      saveActiveSession(creds);
      setSavedSession(creds);
      setActiveCreds(creds);
      setRoom(data.room);
      prevPhaseRef.current = data.room.phase;
      setView('room');
      realtimeRef.current?.connect(creds);
      // Clean ?room= param from URL bar once joined while preserving back-navigation guard
      if (window.location.search) {
        window.history.replaceState(getGuardState(), '', '/');
      }
    } catch {
      setErrorMessage('تعذر الانضمام إلى الغرفة، حاول مجددًا.');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleResumeSession = async () => {
    if (!savedSession) return;
    setLoadingAction('resume');
    setErrorMessage(null);
    setErrorNeedsRefresh(false);
    setErrorNeedsSignIn(false);
    try {
      if (savedSession.transport === 'firestore') {
        if (!cloudUserRef.current) {
          setErrorMessage('سجّل الدخول بحساب Google لاستعادة غرفتك.');
          setErrorNeedsSignIn(true);
          return;
        }
        const fsRes = await firestoreRoomRef.current?.reconnectRoom({
          uid: cloudUserRef.current.uid,
          code: savedSession.roomCode,
        });
        if (!fsRes || !fsRes.ok) {
          clearActiveSession();
          setSavedSession(null);
          setErrorMessage(fsRes?.error || 'انتهت هذه الجلسة.');
          return;
        }
        transportRef.current = 'firestore';
        setActiveCreds(savedSession);
        setRoom(fsRes.room);
        prevPhaseRef.current = fsRes.room.phase;
        setView('room');
        firestoreRoomRef.current?.connect(savedSession.roomCode, cloudUserRef.current.uid);
        return;
      }

      const result = await apiJson<{ room: PublicRoomState }>(
        `/api/rooms/${encodeURIComponent(savedSession.roomCode)}/reconnect`,
        {
          method: 'POST',
          body: JSON.stringify({
            playerId: savedSession.playerId,
            sessionToken: savedSession.sessionToken,
          }),
        },
        1,
      );
      if (!result.ok) {
        if (result.status === 401 || result.status === 404) {
          clearActiveSession();
          setSavedSession(null);
        }
        setErrorMessage(result.error || 'انتهت هذه الجلسة.');
        setErrorNeedsRefresh(Boolean(result.needsRefresh));
        return;
      }
      transportRef.current = 'ws';
      setActiveCreds(savedSession);
      setRoom(result.data.room);
      prevPhaseRef.current = result.data.room.phase;
      setView('room');
      realtimeRef.current?.connect(savedSession);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleDismissSession = () => {
    clearActiveSession();
    setSavedSession(null);
  };

  const handleLeaveRoom = () => {
    setShowLeaveConfirm(false);
    getActiveClient()?.leaveRoom();
    // Fallback local cleanup if socket is temporarily disconnected
    if (transportRef.current === 'ws') {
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
    }
  };

  useRegisterBackOverlay(showLeaveConfirm, () => setShowLeaveConfirm(false));

  useMobileBackNavigation({
    view,
    hasRoom: Boolean(room && activeCreds),
    roomPhase: room?.phase ?? null,
    onCloseHistory: () => setView(room && activeCreds ? 'room' : 'home'),
    onLeaveRoom: handleLeaveRoom,
    onOpenLeaveConfirm: () => setShowLeaveConfirm(true),
    onShowExitPrompt: (msg) => showToast(msg, 2500),
  });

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
    getActiveClient()?.updateSettings(payload);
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
            errorNeedsRefresh={errorNeedsRefresh}
            errorNeedsSignIn={errorNeedsSignIn}
            onSignInAndContinue={() => void handleSignInAndContinue()}
            onClearError={() => {
              setErrorMessage(null);
              setErrorNeedsRefresh(false);
              setErrorNeedsSignIn(false);
              pendingCloudActionRef.current = null;
            }}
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
                onToggleReady={() => getActiveClient()?.toggleReady()}
                onUpdateSettings={handleUpdateSettings}
                onStartRound={() => getActiveClient()?.startRound()}
                onLeaveRoom={handleLeaveRoom}
              />
            )}

            {room.phase === 'playing' && (
              <PlayScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                serverOffsetMs={serverOffsetMs}
                onSyncAnswers={(answers) => getActiveClient()?.syncAnswers(answers)}
                onTriggerAutobus={(answers) => getActiveClient()?.triggerAutobusComplete(answers)}
              />
            )}

            {room.phase === 'reviewing' && (
              <ReviewScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                onCastVote={(answerKey, approve) => getActiveClient()?.castVote(answerKey, approve)}
                onFinalizeVoting={() => getActiveClient()?.finalizeVoting()}
              />
            )}

            {(room.phase === 'results' || room.phase === 'finished') && (
              <ResultsScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                onNextRound={() => getActiveClient()?.nextRound()}
                onPlayAgain={() => getActiveClient()?.playAgain()}
                onLeaveRoom={handleLeaveRoom}
                onOpenHistory={handleOpenHistory}
              />
            )}
          </>
        )}
      </main>

      {/* Leave Active Round Confirmation Modal (triggered by mobile Back during play/review) */}
      {showLeaveConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D36]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-confirm-title"
          onClick={() => setShowLeaveConfirm(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 border-2 border-[#0F1D36] shadow-xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="leave-confirm-title" className="font-display text-lg font-extrabold text-[#0F1D36]">
              هل تريد مغادرة الجولة والعودة للرئيسية؟
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              الجولة لا تزال جارية، ومغادرة الغرفة ستخرجك منها الآن.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowLeaveConfirm(false)}
                className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F1D36] font-bold text-sm transition-colors"
              >
                البقاء في الجولة
              </button>
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="min-h-[44px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm btn-tactile"
              >
                مغادرة للرئيسية
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator wsState={wsState} inRoom={view === 'room'} />
    </div>
  );
}
