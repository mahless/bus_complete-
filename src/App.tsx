import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { LayoutGrid, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import type {
  Category,
  PlayerProfile,
  PlayerTitleBadge,
  PublicRoomState,
  SessionCredentials,
  TitleUnlockAnnouncement,
} from './engine/types.ts';
import type { TitleId } from './data/titlesConfig.ts';
import type { PublicTitleSummary, TitleUnlockRecord } from './engine/titles.ts';
import { BrandLogo } from './components/BrandLogo.tsx';
import { HomeScreen } from './components/HomeScreen.tsx';
import { LobbyScreen } from './components/LobbyScreen.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PlayScreen } from './components/PlayScreen.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { ResultsScreen } from './components/ResultsScreen.tsx';
import { ReturnControlModal } from './components/ReturnControlModal.tsx';
import { ReviewScreen } from './components/ReviewScreen.tsx';
import { SurpriseChallengeScreen } from './components/SurpriseChallengeScreen.tsx';
import { TitlesScreen } from './components/TitlesScreen.tsx';
import { TitleToast } from './components/TitleToast.tsx';
import { TitleUnlockModal } from './components/TitleUnlockModal.tsx';
import {
  getGuardState,
  useMobileBackNavigation,
  useRegisterBackOverlay,
} from './hooks/useMobileBackNavigation.ts';
import { apiJson, warmUpServer } from './services/apiClient.ts';
import {
  ensureCloudUserProfile,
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
  signInAsGuest,
  signInWithGoogle,
  signOutFromGoogle,
} from './services/firebase.ts';
import {
  deleteFirestoreLiveRoom,
  FirestoreRoomClient,
  leaveFirestoreLiveRoom,
  listActiveFirestoreRooms,
  type ActiveRoomSummary,
} from './services/firestoreRoomClient.ts';
import {
  clearRoomActivityLogs,
  deleteRoomActivityLog,
  isOwnerAdminEmail,
  listRoomActivityLogs,
  type RoomActivityLogEntry,
} from './services/roomActivityLog.ts';
import { RealtimeClient, type ConnectionState } from './services/realtimeClient.ts';
import {
  acknowledgeTitleUnlocks,
  bindRoomAuthUid,
  equipMyTitle,
  fetchMyTitles,
  fetchPlayerTitles,
  getAuthHeader,
} from './services/titlesApi.ts';
import {
  buildMatchIdForTitles,
  recordCompletedMatchInFirestore,
} from './services/titlesFirestore.ts';
import { initAppAutoUpdater, type AppUpdaterHandle } from './pwa/appUpdater.ts';
import {
  clearActiveSession,
  clearRoundDrafts,
  loadActiveSession,
  loadOwnedWsRooms,
  loadPlayerProfile,
  loadRecentUsedLetters,
  loadSoundEnabled,
  recordRecentUsedLetter,
  removeOwnedWsRoom,
  saveActiveSession,
  saveOwnedWsRoom,
  savePlayerProfile,
  saveSoundEnabled,
} from './services/sessionStorage.ts';
import { soundFx } from './services/soundFx.ts';

type AppView = 'home' | 'room';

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
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const enabled = loadSoundEnabled();
    soundFx.setEnabled(enabled);
    return enabled;
  });
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudProfile, setCloudProfile] = useState<CloudUserProfile | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [activeRooms, setActiveRooms] = useState<ActiveRoomSummary[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [deletingRoomCode, setDeletingRoomCode] = useState<string | null>(null);
  const [activityLogs, setActivityLogs] = useState<RoomActivityLogEntry[]>([]);
  const [activityLogsLoading, setActivityLogsLoading] = useState(false);
  const [deletingActivityCode, setDeletingActivityCode] = useState<string | null>(null);
  const [clearingActivityLogs, setClearingActivityLogs] = useState(false);
  const [syncingOwnAnswers, setSyncingOwnAnswers] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const updaterRef = useRef<AppUpdaterHandle | null>(null);

  // Authoritative Titles state (synced strictly from server)
  const [myTitlesSummary, setMyTitlesSummary] = useState<PublicTitleSummary | null>(null);
  const [titlesLoading, setTitlesLoading] = useState(false);
  const [titlesError, setTitlesError] = useState<string | null>(null);
  const [equippingTitleId, setEquippingTitleId] = useState<TitleId | 'clear' | null>(null);
  const [titlesViewTarget, setTitlesViewTarget] = useState<{
    isOwn: boolean;
    playerId?: string;
    playerName: string;
    summary: PublicTitleSummary | null;
  } | null>(null);
  const [unlockQueue, setUnlockQueue] = useState<TitleUnlockRecord[]>([]);
  const [titleAnnouncement, setTitleAnnouncement] = useState<TitleUnlockAnnouncement | null>(null);

  // Read optional invite room code from URL (?room=CODE)
  const [initialRoomCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  });

  const prevPhaseRef = useRef<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenTitleToastIdsRef = useRef<Set<string>>(new Set());
  const seenModalUnlockIdsRef = useRef<Set<string>>(new Set());
  const cloudUserRef = useRef<User | null>(null);
  const profileRef = useRef<PlayerProfile>(profile);
  const cloudProfileRef = useRef<CloudUserProfile | null>(null);
  const activeCredsRef = useRef<SessionCredentials | null>(null);
  const roomRef = useRef<PublicRoomState | null>(null);
  const profileSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSyncedRoomKeyRef = useRef<string | null>(null);
  const recordedFinishKeyRef = useRef<string | null>(null);
  const ownTitleBadgeRef = useRef<PlayerTitleBadge | null>(null);
  activeCredsRef.current = activeCreds;
  roomRef.current = room;

  profileRef.current = profile;
  cloudProfileRef.current = cloudProfile;
  ownTitleBadgeRef.current = myTitlesSummary
    ? {
        highestTier: myTitlesSummary.highestTier,
        equippedTitleId: myTitlesSummary.equippedTitleId,
        equippedTitleName: myTitlesSummary.equippedTitleName,
        equippedTitleTier: myTitlesSummary.equippedTitleTier,
      }
    : null;

  const showToast = useCallback((msg: string, durationMs = 4000) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), durationMs);
  }, []);

  const refreshMyTitles = useCallback(async (user: User | null) => {
    if (!user) {
      setMyTitlesSummary(null);
      setUnlockQueue([]);
      return;
    }
    const res = await fetchMyTitles(user);
    if (!res.ok) return;
    setMyTitlesSummary(res.data.summary);
    const freshUnlocks = res.data.unseenUnlocks.filter((u) => {
      if (seenModalUnlockIdsRef.current.has(u.eventId)) return false;
      seenModalUnlockIdsRef.current.add(u.eventId);
      return true;
    });
    if (freshUnlocks.length > 0) {
      setUnlockQueue((prev) => [...prev, ...freshUnlocks]);
      soundFx.playVictory();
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

      // Sound effects on key phase transitions (round start chime is played by PlayScreen's 3s letter draw)
      if (nextRoom.phase === 'playing' && nextRoom.currentRound?.letter) {
        recordRecentUsedLetter(nextRoom.currentRound.letter);
      }
      const prev = prevPhaseRef.current;
      if (prev && prev !== nextRoom.phase) {
        if (nextRoom.phase === 'finished') {
          soundFx.playVictory();
        }
        if (nextRoom.phase === 'results' || nextRoom.phase === 'finished') {
          if (nextRoom.currentRound) {
            clearRoundDrafts(nextRoom.code, nextRoom.currentRound.roundNumber);
          }
        }
      }
      if (nextRoom.phase === 'finished') {
        const user = cloudUserRef.current;
        const myPlayerId = activeCredsRef.current?.playerId;
        if (user && myPlayerId) {
          const matchKey = `${user.uid}_${buildMatchIdForTitles(nextRoom)}`;
          if (recordedFinishKeyRef.current !== matchKey) {
            recordedFinishKeyRef.current = matchKey;
            const myName =
              nextRoom.players.find((p) => p.id === myPlayerId)?.name ??
              (profileRef.current.name.trim() || user.displayName || 'لاعب');
            void recordCompletedMatchInFirestore({
              uid: user.uid,
              room: nextRoom,
              playerId: myPlayerId,
              playerName: myName,
            })
              .then((res) => {
                if (res.summary) {
                  setMyTitlesSummary(res.summary);
                  setTitlesViewTarget((cur) =>
                    cur && cur.isOwn ? { ...cur, summary: res.summary } : cur,
                  );
                }
                const freshUnlocks = res.unlocked.filter((u) => {
                  if (seenModalUnlockIdsRef.current.has(u.eventId)) return false;
                  seenModalUnlockIdsRef.current.add(u.eventId);
                  return true;
                });
                if (freshUnlocks.length > 0) {
                  setUnlockQueue((prevQueue) => [...prevQueue, ...freshUnlocks]);
                  soundFx.playVictory();
                }
                if (res.announcements.length > 0) {
                  for (const ann of res.announcements) {
                    seenTitleToastIdsRef.current.add(ann.eventId);
                  }
                }
                if (transportRef.current === 'firestore' && res.badge) {
                  firestoreRoomRef.current?.syncMyTitleBadge(res.badge, res.announcements);
                }
              })
              .catch(() => {
                // Allow retry on next room update/reload if network dropped
                if (recordedFinishKeyRef.current === matchKey) {
                  recordedFinishKeyRef.current = null;
                }
              });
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
    onTitleUnlocked: (announcement: TitleUnlockAnnouncement) => {
      if (seenTitleToastIdsRef.current.has(announcement.eventId)) return;
      seenTitleToastIdsRef.current.add(announcement.eventId);

      // Owner receives the one-time celebratory modal via server unseenUnlocks
      if (announcement.playerId === activeCredsRef.current?.playerId) {
        if (cloudUserRef.current) {
          void refreshMyTitles(cloudUserRef.current);
        }
        return;
      }

      // Other players receive a brief non-blocking toast that auto-dismisses and never covers answers
      setTitleAnnouncement(announcement);
      if (titleToastTimerRef.current) clearTimeout(titleToastTimerRef.current);
      titleToastTimerRef.current = setTimeout(() => {
        setTitleAnnouncement((cur) => (cur?.eventId === announcement.eventId ? null : cur));
      }, 4500);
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
      if (code === 'ROOM_DELETED' || code === 'ROOM_NOT_FOUND' || code === 'UNAUTHORIZED') {
        const closedCode = activeCredsRef.current?.roomCode;
        realtimeRef.current?.disconnect();
        firestoreRoomRef.current?.disconnect();
        clearActiveSession();
        if (closedCode) {
          removeOwnedWsRoom(closedCode);
          setActiveRooms((prev) => prev.filter((r) => r.code !== closedCode));
        }
        setSavedSession(null);
        setActiveCreds(null);
        setRoom(null);
        prevPhaseRef.current = null;
        setShowLeaveConfirm(false);
        setView('home');
        setErrorMessage(message);
        setErrorNeedsRefresh(false);
        setErrorNeedsSignIn(false);
        showToast(message, 4200);
      } else {
        showToast(message);
      }
    },
    onConnectionChange: (state: ConnectionState) => {
      setWsState(state);
    },
    onAnswerSyncState: (syncing: boolean) => {
      setSyncingOwnAnswers(syncing);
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

  // Wake up backend server on boot (helpful for installed PWAs & cold starts), start instant auto-updater, and cleanup on unmount
  useEffect(() => {
    warmUpServer();
    const updater = initAppAutoUpdater({
      onUpdateReady: () => {
        setUpdateAvailable(true);
      },
      onApplyingUpdate: () => {
        setUpdateAvailable(false);
        showToast('جارٍ تطبيق التحديث الجديد الآن...', 5000);
      },
    });
    updaterRef.current = updater;

    return () => {
      updater.dispose();
      updaterRef.current = null;
      realtimeRef.current?.disconnect();
      firestoreRoomRef.current?.disconnect();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (titleToastTimerRef.current) clearTimeout(titleToastTimerRef.current);
      if (profileSyncTimerRef.current) clearTimeout(profileSyncTimerRef.current);
    };
  }, [showToast]);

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
          setMyTitlesSummary(null);
          setUnlockQueue([]);
          return;
        }

        // Load authoritative titles for the signed-in UID & bind UID to any active WS room
        void refreshMyTitles(user);
        const currentCreds = activeCredsRef.current;
        if (currentCreds && currentCreds.transport !== 'firestore') {
          void bindRoomAuthUid({
            user,
            roomCode: currentCreds.roomCode,
            playerId: currentCreds.playerId,
            sessionToken: currentCreds.sessionToken,
          }).catch(() => {
            // Silent retry on next reconnect
          });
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

        if (user.isAnonymous) {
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

  // Sync room status to Firestore for verified Google-signed-in users
  useEffect(() => {
    if (!cloudUser || cloudUser.isAnonymous || !room || !activeCreds) return;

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

      const authHeaders = await getAuthHeader(cloudUserRef.current);
      const result = await apiJson<{ room: PublicRoomState }>(
        `/api/rooms/${encodeURIComponent(existing.roomCode)}/reconnect`,
        {
          method: 'POST',
          headers: authHeaders,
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

  // Mirror current UI state on document.body.dataset.state, scroll to top, & sync auto-updater safety phase
  useEffect(() => {
    const activePhase = view === 'room' ? (room?.phase ?? null) : null;
    const stateLabel = view === 'room' && room ? room.phase : view;
    document.body.dataset.state = stateLabel;
    updaterRef.current?.setCurrentRoomPhase(activePhase);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [view, room?.phase]);

  const handleProfileChange = (next: PlayerProfile) => {
    setProfile(next);
    savePlayerProfile(next);

    const signedInUser = cloudUserRef.current;
    const trimmed = next.name.trim();
    if (!signedInUser || signedInUser.isAnonymous || !trimmed) return;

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

  const disconnectAllClients = useCallback(() => {
    realtimeRef.current?.disconnect();
    firestoreRoomRef.current?.disconnect();
  }, []);

  const clearLocalRoomState = useCallback(() => {
    clearActiveSession();
    setSavedSession(null);
    setActiveCreds(null);
    setRoom(null);
    prevPhaseRef.current = null;
    recordedFinishKeyRef.current = null;
    setView('home');
  }, []);

  const fetchActiveRooms = useCallback(async () => {
    setRoomsLoading(true);
    try {
      const merged = new Map<string, ActiveRoomSummary>();
      const signedInUser = cloudUserRef.current;

      // 1. Load live Firestore rooms the signed-in user belongs to
      if (signedInUser) {
        const fsRooms = await listActiveFirestoreRooms(signedInUser.uid);
        for (const item of fsRooms) {
          merged.set(item.code, item);
        }
      }

      // 2. Load Express server active rooms when backend is reachable (fast single-attempt check)
      const ownedWs = loadOwnedWsRooms();
      const currentCreds = activeCredsRef.current;
      const wsRes = await apiJson<{
        rooms: Array<{
          code: string;
          phase: PublicRoomState['phase'];
          playerCount: number;
          hostId: string;
          updatedAt: number;
        }>;
      }>('/api/rooms', { method: 'GET' }, 0);

      if (wsRes.ok && Array.isArray(wsRes.data.rooms)) {
        for (const r of wsRes.data.rooms) {
          if (merged.has(r.code)) continue;
          const ownedToken = ownedWs[r.code];
          const isHost =
            (ownedToken && ownedToken.playerId === r.hostId) ||
            (currentCreds?.roomCode === r.code && currentCreds.playerId === r.hostId);
          merged.set(r.code, {
            code: r.code,
            phase: r.phase,
            playerCount: r.playerCount,
            isHost: Boolean(isHost),
            updatedAt: r.updatedAt,
            transport: 'ws',
          });
        }
      }

      // 3. Ensure currently connected room always appears even during transient network blips
      const currentRoom = roomRef.current;
      if (currentRoom && !merged.has(currentRoom.code)) {
        const isHost = currentCreds?.playerId === currentRoom.hostId;
        merged.set(currentRoom.code, {
          code: currentRoom.code,
          phase: currentRoom.phase,
          playerCount: currentRoom.players.length,
          isHost: Boolean(isHost),
          updatedAt: currentRoom.updatedAt,
          transport: transportRef.current,
        });
      }

      setActiveRooms(Array.from(merged.values()).sort((a, b) => b.updatedAt - a.updatedAt));
    } finally {
      setRoomsLoading(false);
    }
  }, []);

  const isOwnerAdmin = isOwnerAdminEmail(cloudUser?.email, cloudUser?.isAnonymous);

  useEffect(() => {
    if (!isOwnerAdmin) {
      setActivityLogs([]);
    }
  }, [isOwnerAdmin]);

  const fetchActivityLogs = useCallback(async () => {
    const user = cloudUserRef.current;
    if (!isOwnerAdminEmail(user?.email, user?.isAnonymous)) {
      setActivityLogs([]);
      return;
    }
    setActivityLogsLoading(true);
    try {
      const items = await listRoomActivityLogs(30);
      setActivityLogs(items);
    } catch {
      showToast('تعذر تحميل سجل الاستخدام الآن، حاول مجددًا.');
    } finally {
      setActivityLogsLoading(false);
    }
  }, [showToast]);

  const handleDeleteActivityLog = async (roomCode: string) => {
    if (!isOwnerAdmin || deletingActivityCode) return;
    setDeletingActivityCode(roomCode);
    try {
      const ok = await deleteRoomActivityLog(roomCode);
      if (ok) {
        setActivityLogs((prev) => prev.filter((item) => item.roomCode !== roomCode));
        showToast(`تم حذف سجل الغرفة (${roomCode}).`);
      } else {
        showToast('تعذر حذف السجل، حاول مجددًا.');
      }
    } finally {
      setDeletingActivityCode(null);
    }
  };

  const handleClearActivityLogs = async () => {
    if (!isOwnerAdmin || clearingActivityLogs || activityLogs.length === 0) return;
    setClearingActivityLogs(true);
    try {
      const ok = await clearRoomActivityLogs(activityLogs.map((item) => item.roomCode));
      if (ok) {
        setActivityLogs([]);
        showToast('تم مسح سجل الاستخدام بنجاح.');
      } else {
        showToast('تعذر مسح سجل الاستخدام، حاول مجددًا.');
      }
    } finally {
      setClearingActivityLogs(false);
    }
  };

  const handleOpenReturnModal = () => {
    setShowReturnModal(true);
    void fetchActiveRooms();
    if (isOwnerAdminEmail(cloudUserRef.current?.email, cloudUserRef.current?.isAnonymous)) {
      void fetchActivityLogs();
    }
  };

  const handleSignOut = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      // Cleanly leave active cloud room before signing out so auth revocation never causes permission errors
      if (roomRef.current && transportRef.current === 'firestore') {
        await firestoreRoomRef.current?.leaveRoom();
        clearLocalRoomState();
      } else if (roomRef.current) {
        realtimeRef.current?.leaveRoom();
        disconnectAllClients();
        clearLocalRoomState();
      }
      setShowReturnModal(false);
      setActiveRooms([]);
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
        res.error.startsWith('حدث خطأ من الخادم'),
    );

  const createRoomViaFirestore = async (user: User, trimmedName: string, totalRounds: number) => {
    if (!firestoreRoomRef.current) return;
    disconnectAllClients();
    const fsRes = await firestoreRoomRef.current.createRoom({
      uid: user.uid,
      playerName: trimmedName,
      avatarId: profileRef.current.avatarId,
      totalRounds,
      initialUsedLetters: loadRecentUsedLetters(),
      initialTitleBadge: ownTitleBadgeRef.current ?? undefined,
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
    disconnectAllClients();
    const fsRes = await firestoreRoomRef.current.joinRoom({
      uid: user.uid,
      code: cleanCode,
      playerName: trimmedName,
      avatarId: profileRef.current.avatarId,
      initialTitleBadge: ownTitleBadgeRef.current ?? undefined,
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
      const authHeaders = await getAuthHeader(cloudUserRef.current);
      const result = await apiJson<{
        room: PublicRoomState;
        playerId: string;
        sessionToken: string;
      }>(
        '/api/rooms',
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            playerName: trimmedName,
            avatarId: profile.avatarId,
            totalRounds,
            initialUsedLetters: loadRecentUsedLetters(),
          }),
        },
        1,
      );
      if (!result.ok) {
        if (isBackendUnavailable(result)) {
          let activeUser = cloudUserRef.current;
          if (!activeUser) {
            try {
              const guestCred = await signInAsGuest();
              activeUser = guestCred.user;
              cloudUserRef.current = activeUser;
              setCloudUser(activeUser);
              showToast('تم الدخول السريع كضيف — استمتع باللعب!');
            } catch {
              // Fall back cleanly to Google sign-in prompt if Anonymous Auth is disabled in Firebase Console
            }
          }
          if (activeUser) {
            await createRoomViaFirestore(activeUser, trimmedName, totalRounds);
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
      disconnectAllClients();
      const creds: SessionCredentials = {
        roomCode: data.room.code,
        playerId: data.playerId,
        sessionToken: data.sessionToken,
        transport: 'ws',
      };
      transportRef.current = 'ws';
      saveOwnedWsRoom(data.room.code, data.playerId, data.sessionToken);
      saveActiveSession(creds);
      setSavedSession(creds);
      setActiveCreds(creds);
      setRoom(data.room);
      prevPhaseRef.current = data.room.phase;
      setView('room');
      realtimeRef.current?.connect(creds);

      if (cloudUserRef.current && !cloudUserRef.current.isAnonymous) {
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
      const authHeaders = await getAuthHeader(cloudUserRef.current);
      const result = await apiJson<{
        room: PublicRoomState;
        playerId: string;
        sessionToken: string;
      }>(
        `/api/rooms/${encodeURIComponent(cleanCode)}/join`,
        {
          method: 'POST',
          headers: authHeaders,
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
          let activeUser = cloudUserRef.current;
          const definitelyNoExpress =
            result.status !== 404 || result.needsRefresh || result.error.startsWith('حدث خطأ من الخادم');
          if (!activeUser && definitelyNoExpress) {
            try {
              const guestCred = await signInAsGuest();
              activeUser = guestCred.user;
              cloudUserRef.current = activeUser;
              setCloudUser(activeUser);
              showToast('تم الدخول السريع كضيف — استمتع باللعب!');
            } catch {
              // Fall back cleanly to Google sign-in prompt if Anonymous Auth is disabled in Firebase Console
            }
          }
          if (activeUser) {
            await joinRoomViaFirestore(activeUser, trimmedName, cleanCode);
            return;
          }
          if (definitelyNoExpress) {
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
      disconnectAllClients();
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

      const authHeaders = await getAuthHeader(cloudUserRef.current);
      const result = await apiJson<{ room: PublicRoomState }>(
        `/api/rooms/${encodeURIComponent(savedSession.roomCode)}/reconnect`,
        {
          method: 'POST',
          headers: authHeaders,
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
    setShowReturnModal(false);
    const activeTransport = transportRef.current;
    const leavingCode = activeCredsRef.current?.roomCode ?? savedSession?.roomCode ?? null;

    if (activeTransport === 'firestore') {
      void firestoreRoomRef.current?.leaveRoom();
    } else if (realtimeRef.current) {
      realtimeRef.current.leaveRoom();
      // Give the leave frame a brief beat to flush before hard socket close
      const wsClient = realtimeRef.current;
      setTimeout(() => {
        if (!activeCredsRef.current) {
          wsClient.disconnect();
        }
      }, 120);
    }

    clearLocalRoomState();
    if (leavingCode) {
      setActiveRooms((prev) => prev.filter((r) => r.code !== leavingCode));
    }
    showToast('تم الخروج من الغرفة، يمكنك إنشاء غرفة جديدة الآن.');
  };

  const handleReturnToActiveRoom = () => {
    setShowReturnModal(false);
    if (room && activeCreds) {
      setView('room');
      return;
    }
    if (savedSession) {
      void handleResumeSession();
    }
  };

  const handleDeleteActiveRoom = async (item: ActiveRoomSummary) => {
    if (deletingRoomCode) return;
    setDeletingRoomCode(item.code);
    try {
      const currentCode = activeCredsRef.current?.roomCode ?? savedSession?.roomCode ?? null;

      if (item.transport === 'firestore') {
        if (item.isHost) {
          const res = await deleteFirestoreLiveRoom(item.code);
          if (!res.ok) {
            showToast(res.error);
            return;
          }
          setActiveRooms((prev) => prev.filter((r) => r.code !== item.code));
          if (currentCode === item.code) {
            disconnectAllClients();
            clearLocalRoomState();
            setShowReturnModal(false);
          }
          showToast(`تم حذف الغرفة (${item.code}) وقطع الاتصال عن جميع اللاعبين.`);
        } else if (cloudUserRef.current) {
          const res = await leaveFirestoreLiveRoom(item.code, cloudUserRef.current.uid);
          if (!res.ok) {
            showToast(res.error);
            return;
          }
          setActiveRooms((prev) => prev.filter((r) => r.code !== item.code));
          if (currentCode === item.code) {
            disconnectAllClients();
            clearLocalRoomState();
            setShowReturnModal(false);
          }
          showToast(`تمت مغادرة الغرفة (${item.code}).`);
        }
        return;
      }

      // Express / WebSocket room deletion
      const owned = loadOwnedWsRooms()[item.code];
      const hostCreds =
        activeCredsRef.current?.roomCode === item.code
          ? {
              playerId: activeCredsRef.current.playerId,
              sessionToken: activeCredsRef.current.sessionToken,
            }
          : owned
            ? { playerId: owned.playerId, sessionToken: owned.sessionToken }
            : null;

      if (!hostCreds) {
        showToast('فقط مضيف الغرفة يمكنه حذفها وقطع الاتصال عن الجميع.');
        return;
      }

      const delRes = await apiJson<{ ok: true }>(
        `/api/rooms/${encodeURIComponent(item.code)}`,
        {
          method: 'DELETE',
          body: JSON.stringify(hostCreds),
        },
        0,
      );

      if (!delRes.ok) {
        if (delRes.status === 404) {
          removeOwnedWsRoom(item.code);
          setActiveRooms((prev) => prev.filter((r) => r.code !== item.code));
          if (currentCode === item.code) {
            disconnectAllClients();
            clearLocalRoomState();
            setShowReturnModal(false);
          }
          showToast(`تمت إزالة الغرفة (${item.code}).`);
          return;
        }
        showToast(delRes.error);
        return;
      }

      removeOwnedWsRoom(item.code);
      setActiveRooms((prev) => prev.filter((r) => r.code !== item.code));
      if (currentCode === item.code) {
        disconnectAllClients();
        clearLocalRoomState();
        setShowReturnModal(false);
      }
      showToast(`تم حذف الغرفة (${item.code}) وقطع الاتصال عن جميع اللاعبين.`);
    } finally {
      setDeletingRoomCode(null);
    }
  };

  const handleEnterListedRoom = async (item: ActiveRoomSummary) => {
    setShowReturnModal(false);
    if (room?.code === item.code && activeCreds) {
      setView('room');
      return;
    }

    if (item.transport === 'firestore') {
      const user = cloudUserRef.current;
      if (!user) {
        showToast('سجّل الدخول بحساب Google أولًا.');
        return;
      }
      setLoadingAction('resume');
      try {
        disconnectAllClients();
        const fsRes = await firestoreRoomRef.current?.reconnectRoom({
          uid: user.uid,
          code: item.code,
        });
        if (fsRes && fsRes.ok) {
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
          firestoreRoomRef.current?.connect(fsRes.room.code, user.uid);
          return;
        }
        const trimmedName = (profileRef.current.name.trim() || user.displayName || 'لاعب').slice(0, 24);
        await joinRoomViaFirestore(user, trimmedName, item.code);
      } finally {
        setLoadingAction(null);
      }
      return;
    }

    // Express / WS room: try owned/saved reconnect first, otherwise join cleanly
    const owned = loadOwnedWsRooms()[item.code];
    const targetCreds: SessionCredentials | null =
      savedSession?.roomCode === item.code && savedSession.transport !== 'firestore'
        ? savedSession
        : owned
          ? {
              roomCode: item.code,
              playerId: owned.playerId,
              sessionToken: owned.sessionToken,
              transport: 'ws',
            }
          : null;

    if (targetCreds) {
      setLoadingAction('resume');
      try {
        const res = await apiJson<{ room: PublicRoomState }>(
          `/api/rooms/${encodeURIComponent(item.code)}/reconnect`,
          {
            method: 'POST',
            body: JSON.stringify({
              playerId: targetCreds.playerId,
              sessionToken: targetCreds.sessionToken,
            }),
          },
          0,
        );
        if (res.ok) {
          disconnectAllClients();
          transportRef.current = 'ws';
          saveActiveSession(targetCreds);
          setSavedSession(targetCreds);
          setActiveCreds(targetCreds);
          setRoom(res.data.room);
          prevPhaseRef.current = res.data.room.phase;
          setView('room');
          realtimeRef.current?.connect(targetCreds);
          return;
        }
      } finally {
        setLoadingAction(null);
      }
    }

    await handleJoinRoom(item.code);
  };

  const activeUnlockModal = unlockQueue[0] ?? null;

  const handleOpenOwnTitles = useCallback(async () => {
    setTitlesError(null);
    setTitlesViewTarget({
      isOwn: true,
      playerName: profileRef.current.name.trim() || cloudProfileRef.current?.displayName || 'أنت',
      summary: myTitlesSummary,
    });
    const user = cloudUserRef.current;
    if (!user) return;
    setTitlesLoading(true);
    try {
      const res = await fetchMyTitles(user);
      if (res.ok) {
        setMyTitlesSummary(res.data.summary);
        setTitlesViewTarget((cur) =>
          cur && cur.isOwn ? { ...cur, summary: res.data.summary } : cur,
        );
      } else {
        setTitlesError(res.error);
      }
    } finally {
      setTitlesLoading(false);
    }
  }, [myTitlesSummary]);

  const handleOpenPlayerTitles = useCallback(
    async (playerId: string, playerName: string) => {
      if (playerId === activeCredsRef.current?.playerId) {
        await handleOpenOwnTitles();
        return;
      }
      setTitlesError(null);
      setTitlesViewTarget({
        isOwn: false,
        playerId,
        playerName,
        summary: null,
      });
      const currentRoom = roomRef.current;
      if (!currentRoom) return;
      setTitlesLoading(true);
      try {
        const res = await fetchPlayerTitles(currentRoom.code, playerId, playerName);
        if (res.ok) {
          setTitlesViewTarget((cur) =>
            cur && cur.playerId === playerId ? { ...cur, summary: res.data.summary } : cur,
          );
        } else {
          setTitlesError(res.error);
        }
      } finally {
        setTitlesLoading(false);
      }
    },
    [handleOpenOwnTitles],
  );

  const handleEquipTitle = useCallback(
    async (titleId: TitleId | null) => {
      const user = cloudUserRef.current;
      if (!user) {
        setTitlesError('سجّل الدخول بحسابك أولًا لاختيار لقب.');
        return;
      }
      setEquippingTitleId(titleId ?? 'clear');
      setTitlesError(null);
      try {
        const res = await equipMyTitle(user, titleId);
        if (!res.ok) {
          setTitlesError(res.error);
          return;
        }
        setMyTitlesSummary(res.data.summary);
        setTitlesViewTarget((cur) =>
          cur && cur.isOwn ? { ...cur, summary: res.data.summary } : cur,
        );
        if (transportRef.current === 'firestore') {
          firestoreRoomRef.current?.syncMyTitleBadge(res.data.badge);
        }
        showToast(
          titleId ? `تم اختيار لقب «${res.data.badge.equippedTitleName ?? ''}» بنجاح!` : 'تم إخفاء اللقب بجانب اسمك.',
          2600,
        );
      } finally {
        setEquippingTitleId(null);
      }
    },
    [showToast],
  );

  const handleDismissUnlockModal = useCallback(() => {
    const current = unlockQueue[0];
    setUnlockQueue((prev) => prev.slice(1));
    if (current && cloudUserRef.current) {
      void acknowledgeTitleUnlocks(cloudUserRef.current, [current.eventId]);
    }
  }, [unlockQueue]);

  const ownTitleBadge: PlayerTitleBadge | null = myTitlesSummary
    ? {
        highestTier: myTitlesSummary.highestTier,
        equippedTitleId: myTitlesSummary.equippedTitleId,
        equippedTitleName: myTitlesSummary.equippedTitleName,
        equippedTitleTier: myTitlesSummary.equippedTitleTier,
      }
    : null;

  useRegisterBackOverlay(showReturnModal, () => setShowReturnModal(false));
  useRegisterBackOverlay(showLeaveConfirm, () => setShowLeaveConfirm(false));
  useRegisterBackOverlay(Boolean(titlesViewTarget), () => setTitlesViewTarget(null));
  useRegisterBackOverlay(Boolean(activeUnlockModal), handleDismissUnlockModal);

  useMobileBackNavigation({
    view,
    hasRoom: Boolean(room && activeCreds),
    roomPhase: room?.phase ?? null,
    onLeaveRoom: handleLeaveRoom,
    onOpenLeaveConfirm: () => setShowLeaveConfirm(true),
    onShowExitPrompt: (msg) => showToast(msg, 2500),
  });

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
      {/* Compact Top Bar (<= 56px height) */}
      <header
        className="fixed inset-x-0 z-30 h-14 bg-white border-b border-[#0F1D36]/12 touch-none"
        style={{ top: 'var(--vv-offset-top, 0px)' }}
      >
        <div className="mx-auto w-full max-w-6xl h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand Logo */}
          <BrandLogo />

          {/* Zone 2: Room Context (when inside a room) */}
          {view === 'room' && room && (
            <div className="hidden sm:flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-600 whitespace-nowrap">
              <span>غرفة</span>
              <span className="font-mono-num font-bold text-[#0F1D36]">{room.code}</span>
              <span aria-hidden="true">·</span>
              <span>
                {room.players.length} {room.players.length === 1 ? 'لاعب' : 'لاعبين'}
              </span>
            </div>
          )}

          {/* Zone 3: Compact Utility Controls */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">

            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={soundEnabled ? 'كتم المؤثرات الصوتية' : 'تفعيل المؤثرات الصوتية'}
              aria-pressed={soundEnabled}
              className="inline-flex items-center justify-center min-h-[38px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] rounded-xl text-[#0F1D36] hover:bg-slate-100 transition-colors"
            >
              {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5 text-slate-400" />}
            </button>

            <button
              type="button"
              onClick={handleOpenReturnModal}
              aria-label="الغرف وإدارة الجلسة والحساب"
              className="relative inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3.5 rounded-xl border border-[#1D4ED8]/25 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors"
            >
              <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>الغرف</span>
              {(room || savedSession) && (
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white"
                />
              )}
            </button>

            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Active Screen */}
      <main className="flex-1 flex flex-col pt-14">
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
            titleBadge={ownTitleBadge}
            onOpenTitles={() => void handleOpenOwnTitles()}
          />
        )}

        {view === 'room' && room && activeCreds && (
          <>
            {room.phase === 'lobby' && (
              <LobbyScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                serverOffsetMs={serverOffsetMs}
                onToggleReady={() => getActiveClient()?.toggleReady()}
                onUpdateSettings={handleUpdateSettings}
                onStartRound={() => getActiveClient()?.startRound()}
                onClaimHost={() => void getActiveClient()?.claimHost()}
                onLeaveRoom={handleLeaveRoom}
                onOpenPlayerTitles={(pid, pname) => void handleOpenPlayerTitles(pid, pname)}
              />
            )}

            {room.phase === 'playing' && (
              <PlayScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                serverOffsetMs={serverOffsetMs}
                syncImmediately={transportRef.current === 'firestore'}
                onSyncAnswers={(answers, roundNumber) =>
                  getActiveClient()?.syncAnswers(answers, roundNumber)
                }
                onTriggerAutobus={(answers) => getActiveClient()?.triggerAutobusComplete(answers)}
              />
            )}

            {room.phase === 'reviewing' && (
              <ReviewScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                serverOffsetMs={serverOffsetMs}
                isSyncingOwnAnswers={syncingOwnAnswers}
                onRetrySyncAnswers={async () => {
                  const rNum = room.currentRound?.roundNumber;
                  if (!rNum) return false;
                  const client = getActiveClient();
                  if (!client) return false;
                  const ok = await client.retryFlushAnswers(rNum);
                  if (ok) {
                    showToast('تمت مزامنة إجاباتك مع المضيف بنجاح!');
                  } else {
                    showToast('تعذر الإرسال حاليًا، تحقق من الشبكة وحاول مجددًا.');
                  }
                  return ok;
                }}
                onCastVote={(answerKey, approve) => getActiveClient()?.castVote(answerKey, approve)}
                onCastBulkVotes={(votes) => getActiveClient()?.castBulkVotes(votes)}
                onSetDuplicate={(answerKey, isDuplicate) =>
                  getActiveClient()?.setDuplicate(answerKey, isDuplicate)
                }
                onClaimHost={() => void getActiveClient()?.claimHost()}
                onFinalizeVoting={async () => {
                  const client = getActiveClient();
                  if (!client) return false;
                  return client.finalizeVoting();
                }}
                onOpenPlayerTitles={(pid, pname) => void handleOpenPlayerTitles(pid, pname)}
              />
            )}

            {room.phase === 'results' && room.challengeState?.activeChallenge && (
              <SurpriseChallengeScreen
                room={room}
                challenge={room.challengeState.activeChallenge}
                currentPlayerId={activeCreds.playerId}
                serverOffsetMs={serverOffsetMs}
                onSubmitAnswer={(answer) => getActiveClient()?.submitChallengeAnswer(answer)}
                onReviewSubmission={(playerId, approve) =>
                  getActiveClient()?.reviewChallengeSubmission(playerId, approve)
                }
                onCloseNoWinner={() => getActiveClient()?.closeChallengeNoWinner()}
                onDismiss={() => getActiveClient()?.dismissChallenge()}
                onClaimHost={() => void getActiveClient()?.claimHost()}
              />
            )}

            {((room.phase === 'results' && !room.challengeState?.activeChallenge) ||
              room.phase === 'finished') && (
              <ResultsScreen
                room={room}
                currentPlayerId={activeCreds.playerId}
                serverOffsetMs={serverOffsetMs}
                onNextRound={() => getActiveClient()?.nextRound()}
                onPlayAgain={() => getActiveClient()?.playAgain()}
                onClaimHost={() => void getActiveClient()?.claimHost()}
                onLeaveRoom={handleLeaveRoom}
                onOpenPlayerTitles={(pid, pname) => void handleOpenPlayerTitles(pid, pname)}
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

      {/* Return & Room Management Modal (opened via Header «عودة» button) */}
      <ReturnControlModal
        isOpen={showReturnModal}
        onClose={() => setShowReturnModal(false)}
        activeRoom={room}
        savedSession={savedSession}
        isViewingRoom={view === 'room' && Boolean(room && activeCreds)}
        isSignedIn={Boolean(cloudUser)}
        isAnonymous={Boolean(cloudUser?.isAnonymous)}
        userDisplayName={cloudProfile?.displayName || cloudUser?.displayName || null}
        userEmail={cloudUser?.email || null}
        authBusy={authBusy}
        activeRooms={activeRooms}
        roomsLoading={roomsLoading}
        deletingRoomCode={deletingRoomCode}
        onRefreshRooms={() => void fetchActiveRooms()}
        onReturnToActiveRoom={handleReturnToActiveRoom}
        onLeaveCurrentRoom={handleLeaveRoom}
        onDeleteRoom={(item) => void handleDeleteActiveRoom(item)}
        onEnterRoom={(item) => void handleEnterListedRoom(item)}
        onSignIn={() => {
          setShowReturnModal(false);
          void handleSignIn();
        }}
        onSignOut={() => void handleSignOut()}
        isOwnerAdmin={isOwnerAdmin}
        ownerUid={isOwnerAdmin ? cloudUser?.uid ?? null : null}
        activityLogs={activityLogs}
        activityLogsLoading={activityLogsLoading}
        deletingActivityCode={deletingActivityCode}
        clearingActivityLogs={clearingActivityLogs}
        onRefreshActivityLogs={() => void fetchActivityLogs()}
        onDeleteActivityLog={(code) => void handleDeleteActivityLog(code)}
        onClearActivityLogs={() => void handleClearActivityLogs()}
      />

      {updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 inset-x-0 z-[95] flex justify-center px-4 pointer-events-none"
        >
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-[#0F1D36] text-white px-4 py-2.5 shadow-2xl border-2 border-amber-400">
            <RefreshCw className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="text-xs sm:text-sm font-bold whitespace-nowrap">
              يتوفر تحديث جديد للتطبيق
            </span>
            <button
              type="button"
              onClick={() => void updaterRef.current?.applyPendingUpdate()}
              className="min-h-[34px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#0F1D36] text-xs font-extrabold whitespace-nowrap btn-tactile"
            >
              تحديث الآن
            </button>
          </div>
        </div>
      )}

      <OfflineIndicator wsState={wsState} inRoom={view === 'room'} />

      {/* Titles Page Overlay */}
      <TitlesScreen
        isOpen={Boolean(titlesViewTarget)}
        isOwnProfile={Boolean(titlesViewTarget?.isOwn)}
        isSignedIn={Boolean(cloudUser)}
        isAnonymous={Boolean(cloudUser?.isAnonymous)}
        targetName={titlesViewTarget?.playerName ?? profile.name.trim()}
        summary={titlesViewTarget?.isOwn ? myTitlesSummary : (titlesViewTarget?.summary ?? null)}
        loading={titlesLoading}
        equippingTitleId={equippingTitleId}
        errorMessage={titlesError}
        onClose={() => setTitlesViewTarget(null)}
        onEquipTitle={(id) => void handleEquipTitle(id)}
        onSignIn={() => {
          void handleSignIn();
        }}
      />

      {/* One-time Celebratory Unlock Modal */}
      <TitleUnlockModal
        unlock={activeUnlockModal}
        onDismiss={handleDismissUnlockModal}
        onOpenTitles={() => {
          handleDismissUnlockModal();
          void handleOpenOwnTitles();
        }}
      />

      {/* Non-blocking auto-dismissing toast for other players */}
      <TitleToast announcement={titleAnnouncement} />

      {/* Global Event & Alert Toast layered above all modals and overlays */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[100] max-w-md w-[calc(100%-2rem)] rounded-2xl bg-[#0F1D36] text-white px-4 py-3 text-center text-sm font-bold shadow-2xl border border-amber-400/60"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
