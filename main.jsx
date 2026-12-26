import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { Crown, Star, Gift, Send, Lock, BookOpen, Save, PartyPopper, Flame, Download, KeyRound, AlertTriangle, Trash2, UserCheck, Tv, ArrowLeft, Camera } from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, collection, onSnapshot, query, where, deleteDoc, getDocs, runTransaction } from 'firebase/firestore';

// --- TUS CLAVES DE FIREBASE ---
const firebaseConfig = {
  apiKey: "AIzaSyAU1fVsSTJW9ftprnPgPcWh3XERfBOW4UM",
  authDomain: "rosconada-26.firebaseapp.com",
  projectId: "rosconada-26",
  storageBucket: "rosconada-26.firebasestorage.app",
  messagingSenderId: "223576223493",
  appId: "1:223576223493:web:b8b7e6dbbeec2ffdc1516c",
  measurementId: "G-H7F5EZT6WZ"
};

// Inicialización de Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// --- EDICIÓN ---
// Cada año guarda sus votos en su propia colección, así no se mezclan con los anteriores.
const EDITION = 2026;
const VOTES_COLLECTION = `rosconada_${EDITION}_votes`;

// --- CONFIGURACIÓN DE USUARIOS Y CONTRASEÑAS ---
// Un PIN por pareja: al entrar se elige quién eres, así que cada pareja necesita un PIN distinto.
// admin: true -> ve los botones "Fotos" y "Resultados" y entra a los resultados sin la clave de admin
const AUTHORIZED_USERS = [
  { name: "Alba", pin: "6432" },
  { name: "Kike", pin: "6432" },
  { name: "Claudia", pin: "0001" },
  { name: "Maroto", pin: "0001" },
  { name: "Maria", pin: "9876" },
  { name: "Juanma", pin: "9876" },
  { name: "Angeles", pin: "5678" },
  { name: "Porti", pin: "5678" },
  { name: "Monica", pin: "2881" },
  { name: "Diego", pin: "2881" },
  { name: "Irene", pin: "9464" },
  { name: "Domin", pin: "9464" },
  { name: "Sami", pin: "1234" },
  { name: "Rafa", pin: "1234" },
  { name: "Ines", pin: "2244" },
  { name: "Borao", pin: "2244" },
  { name: "Paula", pin: "9318" },
  { name: "Blasco", pin: "9318" },
  { name: "Paloma", pin: "8005" },
  { name: "Civi", pin: "8005" },
  { name: "LauraC", pin: "1488" },
  { name: "Edu", pin: "1488", admin: true },
  { name: "MC", pin: "1898" },
  { name: "Gonzalo", pin: "1898" },
  { name: "Bea", pin: "1412" },
  { name: "Pablo", pin: "1412" },
  { name: "Guille", pin: "1412" }
];

// NUMERO DE ROSCONES (uno por PIN: Bea, Pablo y Guille comparten)
const TOTAL_ROSCONES = 13;

// ESCALA DE PUNTUACIÓN (no cambiar con votos ya guardados: cambiarían de significado)
const RATING_OPTIONS = [
  { value: 1, label: 'Flojo', emoji: '😕', color: 'bg-stone-100 border-stone-300' },
  { value: 2, label: 'Sin más', emoji: '😐', color: 'bg-blue-50 border-blue-200' },
  { value: 3, label: 'Rico', emoji: '🙂', color: 'bg-green-50 border-green-200' },
  { value: 4, label: 'Muy rico', emoji: '😋', color: 'bg-orange-50 border-orange-200' },
  { value: 5, label: 'Love it', emoji: '😍', color: 'bg-red-50 border-red-200' }
];
const MAX_RATING = RATING_OPTIONS.length;

const EMPTY_SCORE = { rating: null, notes: '' };

// Ajusta una lista guardada al número actual de roscones
const fitToRoscones = (list, filler) =>
  Array.from({ length: TOTAL_ROSCONES }, (_, i) => (list && list[i]) || filler);

// Espera a tener sesión anónima: sin ella Firebase rechaza leer y guardar
const ensureSignedIn = async () => {
  await auth.authStateReady();
  if (!auth.currentUser) await signInAnonymously(auth);
};

// Ranking por nota media. Los empates comparten puesto (1, 1, 3...) y los que no tienen votos van al final sin puesto.
const rankRoscones = (votes) => {
  const stats = Array.from({ length: TOTAL_ROSCONES }, (_, id) => ({ id, totalPoints: 0, count: 0, comments: [] }));
  votes.forEach(vote => {
    (vote.scores || []).forEach((score, index) => {
      if (index < TOTAL_ROSCONES && score.rating) {
        stats[index].totalPoints += score.rating;
        stats[index].count += 1;
        if (score.notes) stats[index].comments.push(`${vote.participant}: ${score.notes}`);
      }
    });
  });

  const maxCount = Math.max(...stats.map(r => r.count));
  const ranked = stats
    .map(r => ({
      ...r,
      average: r.count > 0 ? Math.round((r.totalPoints / r.count) * 100) / 100 : null,
      fewVotes: r.count > 0 && r.count < maxCount / 2
    }))
    .sort((a, b) => (b.average ?? -1) - (a.average ?? -1) || a.id - b.id);

  ranked.forEach((r, i) => {
    const prev = ranked[i - 1];
    r.position = r.average === null ? null : (prev && prev.average === r.average ? prev.position : i + 1);
  });
  return ranked;
};

// Reduce la foto para que quepa en Firestore (máx. 1 MB por documento) y cargue rápido con datos móviles
const PHOTO_MAX_SIDE = 900;
const PHOTO_MAX_CHARS = 300000;
const shrinkPhoto = async (file) => {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.75, 0.6, 0.45, 0.3]) {
      const photo = canvas.toDataURL('image/jpeg', quality);
      if (photo.length <= PHOTO_MAX_CHARS) return photo;
    }
    throw new Error('La foto sigue siendo demasiado grande');
  } finally {
    URL.revokeObjectURL(url);
  }
};
const photoDoc = (index) => doc(db, VOTES_COLLECTION, `FOTO_${index + 1}`);

// Recuerda en este dispositivo quién ha entrado, hasta que pulse "Salir"
const REMEMBER_KEY = `rosconada_${EDITION}_user`;
const remember = {
  get: () => { try { return AUTHORIZED_USERS.find(u => u.name === localStorage.getItem(REMEMBER_KEY)); } catch { return undefined; } },
  set: (name) => { try { localStorage.setItem(REMEMBER_KEY, name); } catch { /* sin almacenamiento: pedirá el PIN */ } },
  clear: () => { try { localStorage.removeItem(REMEMBER_KEY); } catch { /* nada que borrar */ } }
};

// Recuerda quién ha visto ya las instrucciones en este dispositivo
const introKey = (name) => `rosconada_${EDITION}_instructions_${name}`;
const introSeen = {
  get: (name) => { try { return Boolean(localStorage.getItem(introKey(name))); } catch { return false; } },
  set: (name) => { try { localStorage.setItem(introKey(name), '1'); } catch { /* sin almacenamiento: volverán a salir */ } }
};

// --- EN VIVO (gráfico anónimo) ---
// Todos ven la misma "foto" de la votación, sin números de roscón. Para que nadie pueda votar y desvotar
// mirando qué barra se mueve, solo se renueva pasados unos minutos y si han cambiado varias personas.
const LIVE_EVERY_MS = 5 * 60 * 1000;
const LIVE_MIN_CHANGES = 3;  // personas distintas con cambios desde la última foto
const LIVE_MIN_VOTERS = 5;   // votantes para publicar la primera
const LIVE_MIN_VOTES = 3;    // votos para que un roscón tenga barra
const liveDoc = () => doc(db, VOTES_COLLECTION, 'EN_VIVO');

// Devuelve la nueva foto, o null si todavía no toca
const nextLive = (votes, current, now) => {
  const active = votes.filter(v => (v.scores || []).some(s => s.rating));
  if (!current) {
    if (active.length < LIVE_MIN_VOTERS) return null;
  } else {
    const changed = active.filter(v => current.seen?.[v.participant] !== v.lastUpdated).length;
    if (now - current.updatedAt < LIVE_EVERY_MS || changed < LIVE_MIN_CHANGES) return null;
  }
  return {
    updatedAt: now,
    voters: active.length,
    bars: rankRoscones(active).filter(r => r.count >= LIVE_MIN_VOTES).map(r => Math.round(r.average * 10) / 10),
    seen: Object.fromEntries(active.map(v => [v.participant, v.lastUpdated || '']))
  };
};

const formatAverage = (average) => average === null ? '—' : average.toFixed(2).replace('.', ',');

const App = () => {
  // Estados Generales
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState('login'); 
  const [participantName, setParticipantName] = useState('');
  const [loading, setLoading] = useState(() => Boolean(remember.get()));
  const [errorMsg, setErrorMsg] = useState('');
  
  // Estado Login Usuario
  const [candidates, setCandidates] = useState([]); // quiénes comparten el PIN introducido
  const [userPinInput, setUserPinInput] = useState('');

  // Estado Admin
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [adminError, setAdminError] = useState(false);
  // Fotos de los roscones: { índice: imagen }
  const [photos, setPhotos] = useState({});
  const [uploadingPhoto, setUploadingPhoto] = useState(null);
  const [zoomedPhoto, setZoomedPhoto] = useState(null);
  const [photosVisible, setPhotosVisible] = useState(false); // ¿las ven los invitados al votar?
  const [showIntro, setShowIntro] = useState(false);
  const [live, setLive] = useState(null); // última foto publicada para "En vivo"
  // Modo tele: foto fija de los resultados y cuántos puestos se han descubierto
  const [tvShow, setTvShow] = useState(null);
  const [tvStep, setTvStep] = useState(0);

  // Datos de votación
  const [scores, setScores] = useState(Array(TOTAL_ROSCONES).fill(EMPTY_SCORE));
  const [bestOutfit, setBestOutfit] = useState('');

  // Guardado automático: idle | pending | saving | slow | saved | error
  const [saveStatus, setSaveStatus] = useState('idle');
  const dirtyRef = useRef(false);
  const saveSeqRef = useRef(0);
  const latestRef = useRef({});
  latestRef.current = { participantName, scores, bestOutfit };
  
  // Resultados y Datos
  const [resultsData, setResultsData] = useState(null);
  const [rawVotes, setRawVotes] = useState([]); 

  // Autenticación anónima al cargar
  useEffect(() => {
    signInAnonymously(auth).catch((error) => console.error("Error Auth", error));
    onAuthStateChanged(auth, setUser);
  }, []);

  // Si los invitados ven o no las fotos lo decide el admin desde el panel
  const isInside = Boolean(user) && mode !== 'login' && mode !== 'admin_auth';
  useEffect(() => {
    if (!isInside) return;
    return onSnapshot(doc(db, VOTES_COLLECTION, 'ADMIN_CONFIG'),
        (docSnap) => setPhotosVisible(docSnap.exists() && docSnap.data().photosVisible === true),
        (e) => console.error("Error cargando config:", e));
  }, [isInside]);

  // Fotos en directo: siempre para el admin, y al votar solo si están visibles
  const needsPhotos = isInside && (mode === 'photos' || mode === 'results' || photosVisible);
  // En vivo: todos leen la foto publicada
  useEffect(() => {
    if (!isInside || mode !== 'live') return;
    return onSnapshot(liveDoc(), (docSnap) => setLive(docSnap.exists() ? docSnap.data() : null),
        (e) => console.error("Error cargando en vivo:", e));
  }, [isInside, mode]);

  // ...y la publican solo los dispositivos del admin, mientras tengan la web abierta
  const isPublisher = isInside && (mode === 'results' || mode === 'photos' || AUTHORIZED_USERS.some(u => u.name === participantName && u.admin));
  useEffect(() => {
    if (!isPublisher) return;
    let votes = null;
    let busy = false;
    const publish = async () => {
        if (!votes || busy) return;
        busy = true;
        try {
            await runTransaction(db, async (tx) => {
                const docSnap = await tx.get(liveDoc());
                const next = nextLive(votes, docSnap.exists() ? docSnap.data() : null, Date.now());
                if (next) tx.set(liveDoc(), next);
            });
        } catch (e) {
            console.error("Error publicando en vivo:", e);
        } finally {
            busy = false;
        }
    };
    const stop = onSnapshot(query(collection(db, VOTES_COLLECTION), where('participant', '>', '')),
        (snapshot) => { const first = !votes; votes = snapshot.docs.map(d => d.data()); if (first) publish(); },
        (e) => console.error("Error leyendo votos:", e));
    const timer = setInterval(publish, 60 * 1000);
    return () => { stop(); clearInterval(timer); };
  }, [isPublisher]);

  useEffect(() => {
    if (!needsPhotos) return;
    const q = query(collection(db, VOTES_COLLECTION), where('photoIndex', '>=', 0));
    return onSnapshot(q, (snapshot) => {
        const loaded = {};
        snapshot.docs.map(d => d.data()).forEach(({ photoIndex, photo }) => {
            if (String(photo).startsWith('data:image/')) loaded[photoIndex] = photo;
        });
        setPhotos(loaded);
    }, (e) => console.error("Error cargando fotos:", e));
  }, [needsPhotos]);

  useEffect(() => {
    if (zoomedPhoto === null) return;
    const onKey = (e) => { if (e.key === 'Escape') setZoomedPhoto(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomedPhoto]);

  // --- LÓGICA DE LOGIN ---
  const enterAs = async (person) => {
    setLoading(true);
    setErrorMsg('');

    // Si no se pueden leer los votos anteriores no se entra: se guardarían en blanco encima
    if (!(await loadUserData(person.name))) {
        setErrorMsg('📡 No se han podido cargar tus votos. Comprueba la conexión y vuelve a probar.');
        setLoading(false);
        return;
    }

    remember.set(person.name);
    setParticipantName(person.name);
    setMode('voting');
    setShowIntro(!introSeen.get(person.name));
    setLoading(false);
    setCandidates([]);
    setUserPinInput('');
  };

  const handlePin = () => {
    const matches = AUTHORIZED_USERS.filter(u => u.pin === userPinInput.trim());
    if (matches.length === 0) {
        setErrorMsg('⛔ Ese PIN no es de nadie. Revísalo y vuelve a probar.');
        return;
    }
    setErrorMsg('');
    setCandidates(matches);
    if (matches.length === 1) enterAs(matches[0]);
  };

  const backToPin = () => {
    remember.clear();
    setCandidates([]);
    setUserPinInput('');
    setErrorMsg('');
  };

  // Si este dispositivo ya sabe quién eres, entra directamente
  useEffect(() => {
    const person = remember.get();
    if (!person) return;
    setCandidates([person]);
    enterAs(person);
  }, []);

  const loadUserData = async (name) => {
    try {
      await ensureSignedIn();
      const docSnap = await getDoc(doc(db, VOTES_COLLECTION, name.toLowerCase()));
      const data = docSnap.exists() ? docSnap.data() : {};
      setScores(fitToRoscones(data.scores, EMPTY_SCORE));
      setBestOutfit(data.bestOutfit || '');
      dirtyRef.current = false;
      saveSeqRef.current += 1;
      setSaveStatus('idle');
      return true;
    } catch (e) {
      console.error("Error cargando datos:", e);
      return false;
    }
  };

  // --- LÓGICA DE ADMINISTRADOR ---
  const handleAdminAuth = () => {
    if (adminPasswordInput === "Marotoesimbecil") {
        setAdminError(false);
        setAdminPasswordInput(''); 
        setMode('results');
    } else {
        setAdminError(true);
        setTimeout(() => setAdminError(false), 2000);
    }
  };

  const uploadPhoto = async (index, file) => {
    if (!file) return;
    setUploadingPhoto(index);
    try {
        const photo = await shrinkPhoto(file);
        await setDoc(photoDoc(index), { photoIndex: index, photo });
    } catch (e) {
        console.error("Error subiendo foto:", e);
        alert("No se ha podido subir la foto. Comprueba la conexión o prueba con otra.");
    } finally {
        setUploadingPhoto(null);
    }
  };

  const togglePhotosVisible = async (visible) => {
    try {
        await setDoc(doc(db, VOTES_COLLECTION, 'ADMIN_CONFIG'), { photosVisible: visible }, { merge: true });
    } catch (e) {
        console.error("Error cambiando la visibilidad de las fotos:", e);
        alert("No se ha podido cambiar. Comprueba la conexión.");
    }
  };

  const removePhoto = async (index) => {
    if (!confirm(`¿Quitar la foto del Roscón ${index + 1}?`)) return;
    try {
        await deleteDoc(photoDoc(index));
    } catch (e) {
        console.error("Error quitando foto:", e);
        alert("No se ha podido quitar la foto.");
    }
  };

  // --- GUARDADO DE DATOS DE VOTACIÓN ---
  const saveVotes = async () => {
    const data = latestRef.current;
    if (!data.participantName) return;

    dirtyRef.current = false;
    const seq = ++saveSeqRef.current;
    const isLatest = () => seq === saveSeqRef.current && !dirtyRef.current;
    setSaveStatus('saving');
    // Sin conexión Firebase no da error: se queda esperando a que vuelva
    const slowTimer = setTimeout(() => { if (isLatest()) setSaveStatus('slow'); }, 5000);

    try {
      await setDoc(doc(db, VOTES_COLLECTION, data.participantName.toLowerCase()), {
        participant: data.participantName,
        scores: data.scores,
        bestOutfit: data.bestOutfit,
        lastUpdated: new Date().toISOString()
      });
      if (isLatest()) setSaveStatus('saved');
    } catch (error) {
      console.error("Error guardando:", error);
      if (isLatest()) {
        dirtyRef.current = true;
        setSaveStatus('error');
      }
    } finally {
      clearTimeout(slowTimer);
    }
  };

  const flushVotes = () => { if (dirtyRef.current) saveVotes(); };

  const markDirty = () => {
    dirtyRef.current = true;
    setSaveStatus('pending');
  };

  // Guarda solo, poco después del último cambio
  useEffect(() => {
    if (!dirtyRef.current) return;
    const timer = setTimeout(flushVotes, 800);
    return () => clearTimeout(timer);
  }, [scores, bestOutfit]);

  // Al cambiar de app o bloquear el móvil, guarda sin esperar
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flushVotes(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  // Avisa si se cierra la página con algo sin guardar
  useEffect(() => {
    if (!['pending', 'saving', 'slow', 'error'].includes(saveStatus)) return;
    const onUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [saveStatus]);

  const logout = () => {
    flushVotes();
    setMode('login');
    setShowIntro(false);
    setParticipantName('');
    backToPin();
  };

  // --- MANEJO DE INPUTS ---
  const updateScore = (index, change) => {
    markDirty();
    setScores(prev => prev.map((score, i) => i === index ? { ...score, ...change } : score));
  };
  const handleRating = (index, rating) => updateScore(index, { rating });
  const handleNotes = (index, notes) => updateScore(index, { notes });

  const closeIntro = () => {
    introSeen.set(participantName);
    setShowIntro(false);
  };

  useEffect(() => {
    if (!showIntro) return;
    const onKey = (e) => { if (e.key === 'Escape') closeIntro(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showIntro]);

  const isAdminUser = AUTHORIZED_USERS.some(u => u.name === participantName && u.admin);

  // --- RESULTADOS (NOTA MEDIA) ---
  useEffect(() => {
    if (mode === 'results' && user) {
        const q = query(collection(db, VOTES_COLLECTION), where('participant', '>', '')); // solo votos, sin config ni fotos
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const votes = snapshot.docs
                .map(doc => doc.data())
                .filter(doc => doc.participant);
            setRawVotes(votes); 
            calculateResults(votes);
        });
        return () => unsubscribe();
    }
  }, [mode, user]);

  const calculateResults = (votes) => {
      if (votes.length === 0) {
          setResultsData(null);
          return;
      }
      
      const outfitVotes = {};
      votes.forEach(vote => {
          const name = (vote.bestOutfit || '').trim().toLowerCase();
          if (name) outfitVotes[name] = (outfitVotes[name] || 0) + 1;
      });

      const sortedOutfits = Object.entries(outfitVotes).sort(([,a], [,b]) => b - a);
      setResultsData({ roscones: rankRoscones(votes), outfits: sortedOutfits });
  };

  // --- MODO TELE ---
  // Agrupa por puesto (los empatados salen juntos), del último al primero, y termina con el atuendo
  const startTv = () => {
      const byPosition = {};
      resultsData.roscones.filter(r => r.position).forEach(r => {
          (byPosition[r.position] = byPosition[r.position] || []).push(r);
      });
      const groups = Object.keys(byPosition).map(Number).sort((a, b) => b - a)
          .map(position => ({ position, roscones: byPosition[position] }));
      const topOutfit = resultsData.outfits[0]?.[1];
      const outfits = resultsData.outfits.filter(([, count]) => count === topOutfit);
      setTvStep(0);
      setTvShow({ groups, outfits });
  };
  const tvLastStep = tvShow ? tvShow.groups.length + (tvShow.outfits.length ? 1 : 0) : 0;
  const moveTv = (delta) => setTvStep(step => Math.min(Math.max(step + delta, 0), tvLastStep));

  useEffect(() => {
      if (!tvShow) return;
      const onKey = (e) => {
          if (['ArrowRight', 'PageDown'].includes(e.key)) moveTv(1);
          if (['ArrowLeft', 'PageUp'].includes(e.key)) moveTv(-1);
          if (e.key === 'Escape') setTvShow(null);
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
  }, [tvShow]);

  const resetAllVotes = async () => {
    if (!confirm("⚠️ ¡PELIGRO! ⚠️\n\n¿Estás seguro de que quieres BORRAR TODOS LOS VOTOS? (Las fotos se conservan)\n\nEsta acción no se puede deshacer.")) return;
    if (!confirm("Confirmación final: se borrarán todos los votos.")) return;

    try {
        const querySnapshot = await getDocs(collection(db, VOTES_COLLECTION));
        // Borrar solo los votos: las fotos se conservan
        const deletePromises = querySnapshot.docs
            .filter(doc => doc.data().participant || doc.id === 'EN_VIVO')
            .map(doc => deleteDoc(doc.ref));
        await Promise.all(deletePromises);
        alert("🗑️ ¡Votos eliminados!");
    } catch (error) {
        console.error("Error borrando:", error);
        alert("Error al borrar.");
    }
  };

  const exportToCSV = () => {
    if (rawVotes.length === 0) return alert("No hay votos para exportar");

    let csvContent = "Participante,Mejor Atuendo,";
    for(let i=0; i<TOTAL_ROSCONES; i++) {
        const rName = `Roscón ${i+1}`;
        csvContent += `${rName} Puntos,${rName} Notas,`;
    }
    csvContent += "\n";

    rawVotes.forEach(vote => {
        let row = `"${vote.participant}","${vote.bestOutfit || ''}",`;
        for(let i=0; i<TOTAL_ROSCONES; i++) {
            const score = vote.scores[i] || { rating: '', notes: '' };
            const cleanNote = (score.notes || '').replace(/(\r\n|\n|\r)/gm, " "); 
            row += `${score.rating || ''},"${cleanNote}",`;
        }
        csvContent += row + "\n";
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `Resultados_Rosconada_${EDITION}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const photoButton = (index, size) => photos[index] && (
    <button type="button" onClick={() => setZoomedPhoto(index)} aria-label={`Ampliar foto del Roscón ${index + 1}`} className="shrink-0">
      <img src={photos[index]} alt={`Roscón ${index + 1}`} className={`${size} object-cover rounded-lg border border-black/10`} />
    </button>
  );

  const photoZoom = zoomedPhoto !== null && photos[zoomedPhoto] && (
    <div role="dialog" aria-label={`Foto del Roscón ${zoomedPhoto + 1}`} onClick={() => setZoomedPhoto(null)} className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4 text-white font-sans cursor-pointer">
      <img src={photos[zoomedPhoto]} alt={`Roscón ${zoomedPhoto + 1}`} className="max-w-full max-h-[80vh] rounded-xl" />
      <p className="mt-4 font-bold text-lg">Roscón {zoomedPhoto + 1}</p>
      <p className="text-sm opacity-60">Toca para cerrar</p>
    </div>
  );

  // --- VISTAS ---

  // LOGIN
  if (mode === 'login') {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-900 to-black p-4 flex items-center justify-center font-serif text-white">
        <div className="bg-white/10 backdrop-blur-md p-8 rounded-2xl border border-yellow-500/50 max-w-sm w-full text-center shadow-[0_0_40px_rgba(234,179,8,0.2)]">
          <div className="flex justify-center gap-4 mb-6">
             <span className="text-4xl">👑</span>
             <span className="text-4xl">👑</span>
             <span className="text-4xl">👑</span>
          </div>
          <h1 className="text-3xl font-bold text-yellow-400 mb-2 tracking-widest uppercase">Rosconada<br/>{EDITION}</h1>
          <p className="text-blue-200 mb-8 text-sm">Edición Reyes & Amigos</p>
          
          {candidates.length === 0 ? (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); handlePin(); }}>
                <div className="text-left">
                    <label htmlFor="pin" className="block text-xs font-bold uppercase tracking-wider text-yellow-500/80 mb-1">El PIN de tu pareja:</label>
                    <div className="relative">
                        <input
                            id="pin"
                            type="password"
                            inputMode="numeric"
                            autoComplete="off"
                            placeholder="4 cifras"
                            className="w-full bg-black/40 border border-yellow-600/30 rounded-lg p-3 pl-10 text-lg text-white outline-none focus:border-yellow-400 placeholder-white/40"
                            value={userPinInput}
                            onChange={(e) => { setUserPinInput(e.target.value); setErrorMsg(''); }}
                        />
                        <KeyRound className="absolute left-3 top-3.5 w-5 h-5 text-yellow-500/50" />
                    </div>
                </div>
                <button
                    type="submit"
                    disabled={!userPinInput.trim()}
                    className="w-full bg-yellow-600 hover:bg-yellow-500 disabled:opacity-40 text-black font-bold py-3 rounded-lg shadow-lg transition-transform active:scale-95 flex items-center justify-center gap-2"
                >
                    ENTRAR <UserCheck className="w-5 h-5" />
                </button>
            </form>
          ) : loading ? (
            <p role="status" className="py-8 text-lg text-yellow-200 animate-pulse">Entrando...</p>
          ) : (
            <div className="space-y-3">
                <p className="text-lg text-yellow-200 mb-4">{candidates.length > 1 ? '¿Quién eres?' : `Hola, ${candidates[0].name}`}</p>
                {candidates.map(person => (
                    <button
                        key={person.name}
                        onClick={() => enterAs(person)}
                        className="w-full bg-yellow-600 hover:bg-yellow-500 text-black font-bold text-xl py-4 rounded-lg shadow-lg transition-transform active:scale-95"
                    >
                        {candidates.length > 1 ? person.name : 'Reintentar'}
                    </button>
                ))}
                <button onClick={backToPin} className="text-sm text-blue-200 underline pt-2">Usar otro PIN</button>
            </div>
          )}

          {errorMsg && <p className="text-red-400 mt-4 text-sm bg-red-900/50 p-2 rounded animate-pulse border border-red-500/50">{errorMsg}</p>}
          
          <div className="mt-12 pt-6 border-t border-white/10">
            <button onClick={() => setMode('admin_auth')} className="text-xs text-gray-500 hover:text-yellow-500 flex items-center justify-center gap-2 mx-auto transition-colors">
              <Lock className="w-3 h-3" /> Acceso Real (Admin)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ADMIN AUTH
  if (mode === 'admin_auth') {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center font-serif p-4">
        <div className="bg-stone-900 p-8 rounded-xl border border-red-800 shadow-2xl w-full max-w-xs text-center relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-red-600 to-transparent opacity-50"></div>
            
            <AlertTriangle className="w-12 h-12 text-red-600 mx-auto mb-4" />
            <h2 className="text-xl font-bold text-red-500 mb-2 uppercase tracking-widest">Zona Prohibida</h2>
            <p className="text-xs text-stone-400 mb-6">Introduce la clave secreta de la Logia del Roscón.</p>
            
            <input 
                type="password" 
                autoFocus
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                placeholder="Contraseña..."
                className={`w-full bg-black border ${adminError ? 'border-red-500 animate-shake' : 'border-stone-700'} rounded p-3 mb-4 text-white text-center outline-none focus:border-yellow-500 transition-all`}
                onKeyDown={(e) => e.key === 'Enter' && handleAdminAuth()}
            />
            
            <button 
                onClick={handleAdminAuth}
                className="w-full bg-red-900 hover:bg-red-800 text-white font-bold py-2 rounded mb-4 transition-colors border border-red-700"
            >
                ENTRAR
            </button>

            <button onClick={() => setMode('login')} className="text-stone-500 text-xs hover:text-white underline">
                Volver a zona segura
            </button>
        </div>
      </div>
    );
  }

  // EN VIVO (TODOS): barras anónimas
  if (mode === 'live') {
    const bars = live?.bars || [];
    return (
      <div className="h-[100dvh] min-h-[420px] bg-gradient-to-b from-blue-900 to-black text-white font-sans flex flex-col px-4 md:px-10 py-[2.5vh]">
        <div className="flex justify-between items-center gap-3">
          <h1 className="font-serif font-bold text-yellow-400 text-[max(20px,4vh)] leading-tight">👑 En vivo</h1>
          <button onClick={() => setMode('voting')} className="text-sm bg-white/10 hover:bg-white/20 px-3 py-2 rounded-lg border border-white/20 flex items-center gap-2"><ArrowLeft className="w-4 h-4" /> Volver a votar</button>
        </div>
        {bars.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center">
            <div className="text-7xl mb-4">🤫</div>
            <p className="text-xl font-bold">Aún hay pocos votos</p>
            <p className="text-blue-200 mt-2">El gráfico aparecerá cuando hayan votado unas cuantas personas.</p>
          </div>
        ) : (
          <>
            <p className="text-blue-200 text-[max(13px,2.2vh)] leading-tight mt-[0.5vh]">Así va la cosa... pero no decimos qué roscón es cada uno. 🤫</p>
            <ol className="flex-1 min-h-0 flex flex-col justify-evenly py-[1.5vh]">
              {bars.map((average, i) => (
                <li key={i} className="flex items-center gap-3 text-[max(12px,2.4vh)] leading-none">
                  <span className="w-9 md:w-14 text-right font-bold text-blue-200 shrink-0">{i + 1}.º</span>
                  <span className="flex-1 h-[max(16px,3.8vh)] bg-white/10 rounded-full overflow-hidden">
                    <span
                      className={`h-full rounded-full flex items-center justify-end pr-3 font-bold transition-all duration-1000 ${i === 0 ? 'bg-yellow-400 text-black' : 'bg-blue-400 text-blue-950'}`}
                      style={{ width: `${12 + 88 * (average - 1) / (MAX_RATING - 1)}%` }}
                    >???</span>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
        <p className="text-center text-blue-200 text-[max(12px,2vh)] leading-snug">
          {live && `Han votado ${live.voters} de ${AUTHORIZED_USERS.length} · Actualizado a las ${new Date(live.updatedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}. `}
          Se actualiza cada varios minutos y con votos de varias personas a la vez.
        </p>
      </div>
    );
  }

  // FOTOS (ADMIN): aparte de los resultados, para poder tocarlas sin ver cómo va la votación
  if (mode === 'photos') {
    const photoCount = Object.keys(photos).filter(i => i < TOTAL_ROSCONES).length;
    return (
      <div className="min-h-screen bg-slate-900 p-4 font-sans text-white">
        {photoZoom}
        <div className="max-w-3xl mx-auto pb-10">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-6 bg-slate-800 p-4 rounded-xl border border-slate-700">
            <h1 className="text-2xl font-bold text-blue-300 flex items-center gap-2"><Camera /> Fotos</h1>
            <div className="flex flex-wrap gap-2">
              {isAdminUser
                ? <button onClick={() => setMode('voting')} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500 flex items-center gap-2"><ArrowLeft className="w-4 h-4" /> Mi votación</button>
                : <button onClick={() => setMode('results')} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500 flex items-center gap-2"><ArrowLeft className="w-4 h-4" /> Resultados</button>}
              <button onClick={logout} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500">Salir</button>
            </div>
          </div>

          <p className="text-slate-300 mb-1">Haz una foto a cada roscón ya numerado. Se guarda al elegirla y sale en el modo tele.</p>
          <p className="text-sm font-bold text-yellow-300 mb-4">{photoCount} de {TOTAL_ROSCONES} con foto</p>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
            {Array.from({ length: TOTAL_ROSCONES }, (_, i) => (
              <div key={i} className="bg-slate-800 rounded-xl border border-slate-700 p-3">
                <div className="flex justify-between items-center mb-2 h-6">
                  <span className="font-bold">Roscón {i + 1}</span>
                  {photos[i] && (
                    <button type="button" onClick={() => removePhoto(i)} aria-label={`Quitar foto del Roscón ${i + 1}`} className="p-1 text-slate-400 hover:text-red-400">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {photos[i] && <div className="mb-2 [&>button]:w-full">{photoButton(i, 'w-full h-28')}</div>}
                <label className={`flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-500 bg-slate-700/50 hover:bg-slate-700 focus-within:border-blue-400 text-sm ${photos[i] ? 'py-2' : 'h-36'} ${uploadingPhoto === null ? 'cursor-pointer' : 'opacity-50'}`}>
                  {!photos[i] && <Camera className="w-7 h-7" />}
                  <span>{uploadingPhoto === i ? 'Subiendo...' : photos[i] ? 'Cambiar' : 'Añadir foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    aria-label={`${photos[i] ? 'Cambiar' : 'Añadir'} foto del Roscón ${i + 1}`}
                    disabled={uploadingPhoto !== null}
                    onChange={(e) => { uploadPhoto(i, e.target.files[0]); e.target.value = ''; }}
                  />
                </label>
              </div>
            ))}
          </div>

          <label className="flex items-start gap-3 mb-6 p-4 rounded-xl bg-slate-800 border border-slate-700 cursor-pointer">
            <input type="checkbox" className="mt-1 w-4 h-4" checked={photosVisible} onChange={(e) => togglePhotosVisible(e.target.checked)} />
            <span>Enseñar las fotos a los invitados al votar
              <span className="block text-sm text-slate-400">Ojo: con el roscón entero, cada pareja puede reconocer el suyo.</span>
            </span>
          </label>

          <button onClick={resetAllVotes} className="w-full text-sm bg-red-900/80 hover:bg-red-700 px-3 py-3 rounded-xl flex items-center justify-center gap-2 font-bold border border-red-500 text-red-100">
            <Trash2 className="w-4 h-4" /> Borrar todos los votos (para empezar de cero)
          </button>
        </div>
      </div>
    );
  }

  // MODO TELE (ADMIN)
  if (mode === 'results' && tvShow) {
    const group = tvStep > 0 ? tvShow.groups[tvStep - 1] : null;
    const showOutfit = tvStep > tvShow.groups.length;
    const isWinner = group?.position === 1;
    const medal = { 1: '🥇', 2: '🥈', 3: '🥉' }[group?.position];
    const revealed = tvShow.groups.slice(0, Math.max(tvStep - 1, 0)).reverse();
    // Los tamaños van con la altura de la pantalla para que todo quepa en cualquier tele o portátil
    const tied = group?.roscones.length || 1;
    const photoSize = tied > 4 ? 'h-[10vh]' : tied > 2 ? 'h-[18vh]' : 'h-[27vh]';
    const nameSize = tied > 2 ? 'text-[min(3.5vh,7vw)]' : 'text-[min(6vh,8vw)]';
    const nextLabel = tvStep === 0 ? 'EMPEZAR'
        : tvStep === tvShow.groups.length ? 'PREMIO AL ESTILO'
        : tvShow.groups[tvStep]?.position === 1 ? '¡Y EL GANADOR ES...!' : 'SIGUIENTE';
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-900 to-black text-white font-serif flex flex-col px-6 py-[2.5vh] relative">
        <style>{`
          @keyframes tv-pop { 0% { transform: scale(.6); opacity: 0 } 70% { transform: scale(1.05) } 100% { transform: scale(1); opacity: 1 } }
          @keyframes tv-fall { from { transform: translateY(-10vh) rotate(0) } to { transform: translateY(110vh) rotate(720deg) } }
          .tv-pop { animation: tv-pop .6s ease-out both }
          .tv-confetti { position: absolute; top: 0; width: 12px; height: 20px; pointer-events: none; animation: tv-fall linear infinite both }
          @media (prefers-reduced-motion: reduce) { .tv-pop { animation: none } .tv-confetti { display: none } }
        `}</style>
        {(isWinner || showOutfit) && <div aria-hidden="true" className="fixed inset-0 overflow-hidden pointer-events-none">{Array.from({ length: 60 }, (_, i) => (
          <span key={i} className="tv-confetti" style={{
            left: `${(i * 37) % 100}%`,
            background: ['#facc15', '#ef4444', '#22c55e', '#3b82f6', '#f472b6'][i % 5],
            animationDuration: `${3 + (i % 7) * 0.5}s`,
            animationDelay: `-${(i * 13) % 50 / 10}s`
          }} />
        ))}</div>}

        <div className="flex justify-between items-center text-blue-200">
          <span className="tracking-widest uppercase font-bold text-yellow-400">Rosconada {EDITION}</span>
          <button onClick={() => setTvShow(null)} className="text-sm opacity-50 hover:opacity-100">Cerrar</button>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center text-center py-[1.5vh] relative z-10">
          {tvStep === 0 && (
            <>
              <div className="text-[16vh] leading-tight">👑</div>
              <h1 className="text-[min(12vh,14vw)] leading-tight font-bold text-yellow-400">El veredicto</h1>
              <p className="text-[min(4vh,5vw)] text-blue-200 mt-[2vh]">{tvShow.groups.reduce((n, g) => n + g.roscones.length, 0)} roscones, un solo trono</p>
            </>
          )}
          {group && (
            <div key={group.position} className="tv-pop w-full">
              <div className="text-[min(11vh,20vw)] leading-none font-black text-yellow-400">{medal} {group.position}.º</div>
              {group.roscones.length > 1 && <p className="text-[3vh] leading-tight text-blue-200 mt-[1vh]">¡Empate!</p>}
              <div className="flex flex-wrap justify-center gap-[2vh] mt-[2vh]">
                {group.roscones.map(r => (
                  <div key={r.id} className={`rounded-2xl border-2 px-[4vh] py-[2vh] ${isWinner ? 'bg-yellow-500 border-yellow-200 text-black' : 'bg-white/10 border-yellow-500/50'}`}>
                    {photos[r.id] && <img src={photos[r.id]} alt="" className={`${photoSize} max-w-full mx-auto mb-[1.5vh] rounded-xl object-cover`} />}
                    <div className={`${nameSize} leading-tight font-bold`}>Roscón {r.id + 1}</div>
                    <div className="text-[4.5vh] leading-tight font-bold mt-[0.5vh]">{formatAverage(r.average)} <span className="text-[2.5vh] font-normal opacity-70">de {MAX_RATING} · {r.count} {r.count === 1 ? 'voto' : 'votos'}</span></div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {showOutfit && (
            <div key="outfit" className="tv-pop">
              <div className="text-[16vh] leading-tight">🧥</div>
              <h2 className="text-[min(7vh,9vw)] leading-tight font-bold text-green-300">Premio al estilo</h2>
              <div className="text-[min(13vh,14vw)] leading-tight font-black mt-[2vh] capitalize">{tvShow.outfits.map(([name]) => name).join(' y ')}</div>
              <p className="text-[4vh] text-blue-200 mt-[1vh]">{tvShow.outfits[0][1]} {tvShow.outfits[0][1] === 1 ? 'voto' : 'votos'}</p>
            </div>
          )}
        </div>

        {revealed.length > 0 && !showOutfit && (
          <div className="flex flex-wrap justify-center gap-x-2 gap-y-1 mb-[1.5vh] text-[max(12px,1.9vh)] leading-tight text-blue-200 relative z-10">
            {revealed.map(g => g.roscones.map(r => (
              <span key={r.id} className="bg-white/10 rounded-full px-3 py-1">{g.position}.º Roscón {r.id + 1}</span>
            )))}
          </div>
        )}

        <div className="flex justify-center gap-4 sticky bottom-[1vh] z-20">
          {tvStep > 0 && <button onClick={() => moveTv(-1)} className="px-5 py-[1.2vh] rounded-xl border border-white/20 bg-black/60 text-white/70 hover:text-white">Atrás</button>}
          {tvStep < tvLastStep && <button onClick={() => moveTv(1)} className="bg-yellow-500 hover:bg-yellow-400 text-black font-bold px-8 py-[1.2vh] rounded-xl text-[max(18px,2.8vh)] shadow-lg">{nextLabel}</button>}
        </div>
      </div>
    );
  }

  // RESULTADOS (ADMIN)
  if (mode === 'results') {
    return (
        <div className="min-h-screen bg-slate-900 p-4 font-sans text-white">
            {photoZoom}
            <div className="max-w-3xl mx-auto pb-20">
                <div className="flex flex-col md:flex-row justify-between items-center mb-6 bg-slate-800 p-4 rounded-xl border border-slate-700 gap-4">
                    <h1 className="text-2xl font-bold text-yellow-400 flex items-center gap-2">
                        <PartyPopper /> Resultados
                    </h1>
                    <div className="flex flex-wrap gap-2 justify-center">
                        {resultsData?.roscones.some(r => r.position) && (
                            <button
                                onClick={startTv}
                                className="text-sm bg-yellow-500 hover:bg-yellow-400 text-black px-3 py-2 rounded flex items-center gap-2 font-bold border border-yellow-300"
                            >
                                <Tv className="w-4 h-4" /> Modo tele
                            </button>
                        )}
                        <button 
                            onClick={exportToCSV}
                            className="text-sm bg-green-700 hover:bg-green-600 px-3 py-2 rounded flex items-center gap-2 font-bold border border-green-500"
                        >
                            <Download className="w-4 h-4" /> CSV
                        </button>
                        <button onClick={() => setMode('photos')} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500 flex items-center gap-2">
                            <Camera className="w-4 h-4" /> Fotos
                        </button>
                        {isAdminUser && (
                            <button onClick={() => setMode('voting')} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500 flex items-center gap-2">
                                <ArrowLeft className="w-4 h-4" /> Mi votación
                            </button>
                        )}
                        <button onClick={logout} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500">Salir</button>
                    </div>
                </div>

                {!resultsData ? (
                    <div className="text-center p-10 text-stone-400 border-2 border-dashed border-stone-700 rounded-xl">
                        <div className="text-4xl mb-4">🏜️</div>
                        <p>Aún no hay votos registrados.</p>
                    </div>
                ) : (
                    <div className="space-y-8">
                        <div className="bg-slate-800 rounded-xl p-6 border border-yellow-500/20 shadow-xl">
                            <h2 className="text-xl font-bold mb-6 text-center text-yellow-200 tracking-wider flex items-center justify-center gap-2"><Crown className="text-yellow-500"/> PODIUM DE ROSCONES</h2>
                            <div className="space-y-4">
                                {resultsData.roscones.map((r) => (
                                    <div key={r.id} className="bg-slate-700/50 rounded-lg p-4 transition-all hover:bg-slate-700 border border-slate-600/50">
                                        <div className="flex items-center gap-4 mb-2">
                                            <div className={`text-3xl font-black w-10 text-center ${r.position===1 ? 'text-yellow-400 drop-shadow-[0_0_10px_rgba(250,204,21,0.5)]' : r.position===2 ? 'text-gray-300' : r.position===3 ? 'text-amber-700' : 'text-slate-600'}`}>{r.position ? `#${r.position}` : '—'}</div>
                                            {photoButton(r.id, 'w-14 h-14')}
                                            <div className="flex-grow">
                                                <div className="font-bold text-lg text-white">
                                                    Roscón {r.id + 1}
                                                </div>
                                                <div className="text-xs text-slate-400">{r.count === 0 ? 'Sin votos' : `${r.count} ${r.count === 1 ? 'catador' : 'catadores'}`}{r.fewVotes && <span className="text-amber-400"> · pocos votos</span>}</div>
                                            </div>
                                            <div className="text-2xl font-black text-green-400 bg-slate-800 px-3 py-1 rounded-lg border border-green-500/30 min-w-[80px] text-center">
                                                {formatAverage(r.average)} <span className="text-xs font-normal text-green-600">/ {MAX_RATING}</span>
                                            </div>
                                        </div>
                                        {r.comments.length > 0 && (
                                            <div className="mt-2 pl-14 text-xs italic text-slate-400 border-l-2 border-slate-600 space-y-1">
                                                {r.comments.map((c, idx) => <div key={idx}>"{c}"</div>)}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="bg-gradient-to-r from-green-900 to-emerald-900 rounded-xl p-6 border border-green-500/30 shadow-lg">
                            <h2 className="text-xl font-bold mb-6 text-center text-green-200 flex items-center justify-center gap-2"><Gift /> PREMIO AL ESTILO</h2>
                            <div className="flex flex-wrap gap-3 justify-center">
                                {resultsData.outfits.map(([name, count], i) => (
                                    <div key={name} className={`px-4 py-2 rounded-full flex items-center gap-2 shadow-lg ${i===0 ? 'bg-yellow-500 text-black font-bold transform scale-110' : 'bg-black/30 text-green-100 border border-green-700'}`}>
                                        <span className="capitalize">{name}</span>
                                        <span className="bg-white text-black text-xs rounded-full w-6 h-6 flex items-center justify-center font-black shadow-inner">{count}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
  }

  // VOTACIÓN (USUARIO)
  const pendingRoscones = scores.map((s, i) => s.rating ? null : i).filter(i => i !== null);
  const ratedCount = TOTAL_ROSCONES - pendingRoscones.length;
  const saveInfo = {
    idle: 'Tus votos se guardan solos',
    pending: 'Guardando...',
    saving: 'Guardando...',
    slow: '📡 Sin conexión: no cierres la página, se guardará al volver',
    saved: '✅ Guardado',
    error: '⚠️ No se ha podido guardar. Pulsa el botón para reintentar'
  }[saveStatus];

  return (
    <div className="min-h-screen bg-[#FDFBF7] font-serif pb-32">
        {photosVisible && photoZoom}
        {showIntro && (
            <div role="dialog" aria-modal="true" aria-labelledby="intro-title" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                <div className="bg-[#FDFBF7] rounded-2xl border-4 border-yellow-600 shadow-2xl max-w-md w-full max-h-full flex flex-col">
                    <div className="p-5 overflow-y-auto text-stone-700 font-sans text-[15px] leading-snug">
                        <h2 id="intro-title" className="text-2xl font-bold font-serif text-[#8B0000] text-center mb-4">👑 ¿Cómo se juega?</h2>
                        <ol className="space-y-3 list-decimal pl-5 marker:font-bold marker:text-[#8B0000]">
                            <li><b>Es una cata a ciegas.</b> Hay {TOTAL_ROSCONES} roscones, cada uno con su número. No sabrás cuál es el tuyo hasta el final. Si crees reconocerlo, ¡no lo digas!</li>
                            <li>
                                <b>Pruébalos todos y puntúalos:</b>
                                <span className="grid grid-cols-5 gap-1 mt-2 text-center">
                                    {RATING_OPTIONS.map(o => (
                                        <span key={o.value}><span className="block text-2xl">{o.emoji}</span><span className="block text-[11px] leading-tight">{o.label}</span></span>
                                    ))}
                                </span>
                            </li>
                            <li><b>Apunta tu opinión</b> si quieres, para acordarte. Quien organiza puede leerla con tu nombre.</li>
                            <li><b>Vota el mejor atuendo</b> al final de la página.</li>
                            <li><b>Se guarda solo.</b> Puedes cambiar tus votos hasta el veredicto. Antes de cerrar, mira que ponga "✅ Guardado".</li>
                            <li><b>En vivo</b> ves cómo va la votación, sin saber qué roscón es cada barra.</li>
                            <li><b>El veredicto</b> sale al final, en pantalla grande y con la foto de cada roscón. Si el ganador es el tuyo, ¡levántate y dilo!</li>
                        </ol>
                    </div>
                    <div className="p-4 pt-3 border-t border-stone-200">
                        <button autoFocus onClick={closeIntro} className="w-full bg-[#8B0000] hover:bg-red-900 text-white font-bold py-3 rounded-xl">¡A CATAR!</button>
                    </div>
                </div>
            </div>
        )}
        <div className="bg-[#8B0000] text-yellow-100 px-4 py-3 shadow-lg sticky top-0 z-20 border-b-4 border-yellow-600">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2">
                <Crown className="fill-yellow-500 text-yellow-600 w-6 h-6" />
                <span className="font-bold tracking-widest text-sm md:text-base">ROSCONADA '{String(EDITION).slice(-2)}</span>
            </div>
            <div className="flex items-center gap-3">
                <span className="text-xs md:text-sm bg-black/20 px-3 py-1 rounded-full border border-white/10 flex items-center gap-1">
                    🐫 {participantName}
                </span>
                <button onClick={logout} className="text-xs opacity-60 hover:opacity-100">Salir</button>
            </div>
          </div>
          <div className="flex gap-2 mt-2 font-sans">
              <button onClick={() => { flushVotes(); setMode('live'); }} className="flex-1 text-xs bg-yellow-500 text-black font-bold px-3 py-1.5 rounded-full">📊 En vivo</button>
              {isAdminUser && (
                <>
                  <button onClick={() => { flushVotes(); setMode('photos'); }} className="flex-1 text-xs bg-yellow-500 text-black font-bold px-3 py-1.5 rounded-full">Fotos</button>
                  <button onClick={() => { flushVotes(); setMode('results'); }} className="flex-1 text-xs bg-yellow-500 text-black font-bold px-3 py-1.5 rounded-full">Resultados</button>
                </>
              )}
          </div>
          <button
              onClick={() => document.getElementById(`roscon-${pendingRoscones[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              disabled={pendingRoscones.length === 0}
              className="w-full mt-2 text-left font-sans"
          >
              <span className="flex justify-between text-xs mb-1">
                  <span className="font-bold">{ratedCount} de {TOTAL_ROSCONES} puntuados</span>
                  <span>{pendingRoscones.length === 0 ? '¡Cata completa! 🎉' : 'Ir al siguiente pendiente ↓'}</span>
              </span>
              <span className="block h-1.5 bg-black/30 rounded-full overflow-hidden">
                  <span className="block h-full bg-yellow-400 transition-all" style={{ width: `${(ratedCount / TOTAL_ROSCONES) * 100}%` }} />
              </span>
          </button>
        </div>

        <div className="max-w-3xl mx-auto p-4 space-y-6">
            <div className="text-center py-4">
                <p className="text-[#8B0000] text-sm italic opacity-80">"Que gane el de nata..."</p>
            </div>

            {scores.map((score, index) => (
                <div key={index} id={`roscon-${index}`} className={`bg-white rounded-xl shadow-md border-2 ${score.rating ? 'border-[#E5E5E5]' : 'border-amber-300 border-dashed'} overflow-hidden group hover:border-yellow-400 transition-colors`}>
                    <div className="bg-stone-100 p-3 border-b border-stone-200 flex justify-between items-center">
                        <div className="flex items-center gap-2">
                            {photosVisible && photoButton(index, 'w-20 h-20')}
                            <span className="bg-[#8B0000] text-white text-xs font-bold px-2 py-1 rounded shadow-sm">#{index + 1}</span>
                            <span className="font-bold text-stone-800">Roscón {index + 1}</span>
                        </div>
                        {score.rating
                            ? <Star className="w-4 h-4 text-yellow-500 fill-yellow-500" />
                            : <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full font-sans">Pendiente</span>}
                    </div>

                    <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="grid grid-cols-5 gap-1.5">
                            {RATING_OPTIONS.map((option) => (
                                <button
                                    key={option.value}
                                    onClick={() => handleRating(index, option.value)}
                                    className={`
                                        flex flex-col items-center justify-center py-3 rounded-lg border-2 transition-all
                                        ${score.rating === option.value 
                                            ? 'bg-yellow-100 border-yellow-500 shadow-inner transform scale-95' 
                                            : `${option.color} hover:brightness-95`}
                                    `}
                                >
                                    <span className="text-2xl mb-1 filter drop-shadow-sm">{option.emoji}</span>
                                    <span className="text-[10px] leading-tight text-center font-bold uppercase text-stone-600">{option.label}</span>
                                </button>
                            ))}
                        </div>

                        <div className="relative">
                            <BookOpen className="absolute top-3 left-3 w-4 h-4 text-stone-400" />
                            <textarea
                                value={score.notes}
                                onChange={(e) => handleNotes(index, e.target.value)}
                                placeholder={`Opinión del Roscón ${index+1}...`}
                                className="w-full h-full min-h-[80px] pl-9 pr-3 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg focus:border-[#8B0000] focus:bg-white outline-none resize-none transition-colors font-sans"
                            />
                        </div>
                    </div>
                </div>
            ))}

            <div className="bg-gradient-to-r from-green-800 to-emerald-900 rounded-xl p-6 text-white shadow-lg border-2 border-yellow-500/50 relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-10"><Gift size={100} /></div>
                <h3 className="font-bold text-yellow-400 uppercase tracking-widest mb-4 flex items-center gap-2 relative z-10">
                    <Star className="fill-yellow-400" size={16}/> Bonus: Mejor Atuendo
                </h3>
                <div className="relative z-10">
                    <label className="text-xs text-green-200 block mb-1 uppercase font-bold">¿Quién lleva el jersey más molón?</label>
                    <select
                        value={bestOutfit}
                        onChange={(e) => { markDirty(); setBestOutfit(e.target.value); }}
                        className="w-full bg-black/20 border border-green-600 rounded-lg p-3 text-white placeholder-green-300/50 focus:border-yellow-400 focus:bg-black/40 outline-none transition-all cursor-pointer"
                    >
                        <option value="" className="text-black bg-white" disabled>Selecciona al más elegante...</option>
                        {AUTHORIZED_USERS.map((u) => (
                            <option key={u.name} value={u.name} className="text-black bg-white">
                                {u.name}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
        </div>

        <div className="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-lg border-t border-stone-200 p-4 shadow-[0_-5px_20px_rgba(0,0,0,0.1)] z-30">
            <div className="max-w-3xl mx-auto flex gap-3">
                <button
                    onClick={() => setShowIntro(true)}
                    className="border-2 border-[#8B0000] text-[#8B0000] hover:bg-red-50 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 text-sm"
                >
                    <BookOpen className="w-5 h-5" /> Instrucciones
                </button>
                <button 
                    onClick={saveVotes}
                    className="flex-1 bg-[#8B0000] hover:bg-red-900 text-white font-bold py-3 px-4 rounded-xl shadow-lg flex items-center justify-center gap-2 transition-transform active:scale-95"
                >
                    <Save className="w-5 h-5" /> 
                    <span>GUARDAR</span>
                </button>
            </div>
            <p role="status" className={`text-center text-xs mt-2 font-sans ${['slow', 'error'].includes(saveStatus) ? 'text-red-700 font-bold' : 'text-stone-500'}`}>
                {saveInfo}
            </p>
        </div>
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

