import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { Crown, Star, Gift, Send, Lock, BookOpen, Save, PartyPopper, Flame, Download, KeyRound, AlertTriangle, Trash2, UserCheck, Tag, Edit3, Tv, ArrowLeft, Camera } from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, collection, onSnapshot, query, where, deleteDoc, getDocs } from 'firebase/firestore';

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
// admin: true -> ve el botón "Panel" y entra a los resultados sin la clave de admin
const AUTHORIZED_USERS = [
  { name: "Kike", pin: "6432" },
  { name: "Alba", pin: "6432" },
  { name: "Maroto", pin: "0001" },
  { name: "Claudia", pin: "0001" },
  { name: "Juanma", pin: "9876" },
  { name: "Maria", pin: "9876" },
  { name: "Porti", pin: "5678" },
  { name: "Angeles", pin: "5678" },
  { name: "Diego", pin: "2881" },
  { name: "Monica", pin: "2881" },
  { name: "Domin", pin: "9464" },
  { name: "Irene", pin: "9464" },
  { name: "Rafa", pin: "1234" },
  { name: "Sami", pin: "1234" },
  { name: "Borao", pin: "2244" },
  { name: "Ines", pin: "2244" },
  { name: "Blasco", pin: "9318" },
  { name: "Paula", pin: "9318" },
  { name: "Civi", pin: "8005" },
  { name: "Paloma", pin: "8005" },
  { name: "LauraC", pin: "1488" },
  { name: "Edu", pin: "1488", admin: true },
  { name: "MC", pin: "1898" },
  { name: "Gonzalo", pin: "1898" },
  { name: "Guille", pin: "5516" }
];

// NUMERO DE ROSCONES (uno por pareja + el de Guille)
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
  // Nuevo: Nombres de los roscones (Solo Admin)
  const [rosconNames, setRosconNames] = useState(Array(TOTAL_ROSCONES).fill(''));
  const [showNameEditor, setShowNameEditor] = useState(false);
  const [namesLoaded, setNamesLoaded] = useState(false);
  // Fotos de los roscones: { índice: imagen }
  const [photos, setPhotos] = useState({});
  const [uploadingPhoto, setUploadingPhoto] = useState(null);
  const [zoomedPhoto, setZoomedPhoto] = useState(null);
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

  // Cargar nombres de roscones al entrar en resultados (ya con sesión iniciada)
  useEffect(() => {
    if (mode !== 'results' || !user) return;
    const fetchConfig = async () => {
        try {
            const docSnap = await getDoc(doc(db, VOTES_COLLECTION, 'ADMIN_CONFIG'));
            setRosconNames(fitToRoscones(docSnap.exists() ? docSnap.data().rosconNames : [], ''));
            setNamesLoaded(true);
        } catch (e) {
            console.error("Error cargando config admin:", e);
        }
    };
    fetchConfig();
  }, [mode, user]);

  // Fotos en directo, tanto al votar como en resultados
  const needsPhotos = Boolean(user) && (mode === 'voting' || mode === 'results');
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

  // Guardar nombres de los roscones
  const saveRosconNames = async () => {
    try {
        await setDoc(doc(db, VOTES_COLLECTION, 'ADMIN_CONFIG'), {
            rosconNames: rosconNames
        }, { merge: true });
        alert("✅ Nombres de roscones actualizados");
        setShowNameEditor(false);
    } catch (e) {
        console.error("Error guardando nombres:", e);
        alert("Error al guardar nombres");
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

  const removePhoto = async (index) => {
    if (!confirm(`¿Quitar la foto del Roscón ${index + 1}?`)) return;
    try {
        await deleteDoc(photoDoc(index));
    } catch (e) {
        console.error("Error quitando foto:", e);
        alert("No se ha podido quitar la foto.");
    }
  };

  const handleRosconNameChange = (index, value) => {
      const newNames = [...rosconNames];
      newNames[index] = value;
      setRosconNames(newNames);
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
    if (!confirm("⚠️ ¡PELIGRO! ⚠️\n\n¿Estás seguro de que quieres BORRAR TODOS LOS VOTOS? (Los nombres y las fotos se conservan)\n\nEsta acción no se puede deshacer.")) return;
    if (!confirm("Confirmación final: se borrarán todos los votos.")) return;

    try {
        const querySnapshot = await getDocs(collection(db, VOTES_COLLECTION));
        // Borrar solo los votos: los nombres y las fotos de los roscones se conservan
        const deletePromises = querySnapshot.docs
            .filter(doc => doc.data().participant)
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
        // Usar el nombre asignado si existe en la cabecera del CSV
        const rName = rosconNames[i] ? `Roscón ${i+1} (${rosconNames[i]})` : `Roscón ${i+1}`;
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

  // MODO TELE (ADMIN)
  if (mode === 'results' && tvShow) {
    const group = tvStep > 0 ? tvShow.groups[tvStep - 1] : null;
    const showOutfit = tvStep > tvShow.groups.length;
    const isWinner = group?.position === 1;
    const medal = { 1: '🥇', 2: '🥈', 3: '🥉' }[group?.position];
    const revealed = tvShow.groups.slice(0, Math.max(tvStep - 1, 0)).reverse();
    const nextLabel = tvStep === 0 ? 'EMPEZAR'
        : tvStep === tvShow.groups.length ? 'PREMIO AL ESTILO'
        : tvShow.groups[tvStep]?.position === 1 ? '¡Y EL GANADOR ES...!' : 'SIGUIENTE';
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-900 to-black text-white font-serif flex flex-col p-6 overflow-hidden relative">
        <style>{`
          @keyframes tv-pop { 0% { transform: scale(.6); opacity: 0 } 70% { transform: scale(1.05) } 100% { transform: scale(1); opacity: 1 } }
          @keyframes tv-fall { from { transform: translateY(-10vh) rotate(0) } to { transform: translateY(110vh) rotate(720deg) } }
          .tv-pop { animation: tv-pop .6s ease-out both }
          .tv-confetti { position: absolute; top: 0; width: 12px; height: 20px; pointer-events: none; animation: tv-fall linear infinite both }
          @media (prefers-reduced-motion: reduce) { .tv-pop { animation: none } .tv-confetti { display: none } }
        `}</style>
        {(isWinner || showOutfit) && Array.from({ length: 60 }, (_, i) => (
          <span key={i} className="tv-confetti" style={{
            left: `${(i * 37) % 100}%`,
            background: ['#facc15', '#ef4444', '#22c55e', '#3b82f6', '#f472b6'][i % 5],
            animationDuration: `${3 + (i % 7) * 0.5}s`,
            animationDelay: `-${(i * 13) % 50 / 10}s`
          }} />
        ))}

        <div className="flex justify-between items-center text-blue-200">
          <span className="tracking-widest uppercase font-bold text-yellow-400">Rosconada {EDITION}</span>
          <button onClick={() => setTvShow(null)} className="text-sm opacity-50 hover:opacity-100">Cerrar</button>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center text-center py-6 relative z-10">
          {tvStep === 0 && (
            <>
              <div className="text-8xl mb-6">👑</div>
              <h1 className="text-5xl md:text-7xl font-bold text-yellow-400">El veredicto</h1>
              <p className="text-2xl text-blue-200 mt-4">{tvShow.groups.reduce((n, g) => n + g.roscones.length, 0)} roscones, un solo trono</p>
            </>
          )}
          {group && (
            <div key={group.position} className="tv-pop w-full">
              <div className="text-7xl md:text-8xl font-black text-yellow-400">{medal} {group.position}.º</div>
              {group.roscones.length > 1 && <p className="text-2xl text-blue-200 mt-2">¡Empate!</p>}
              <div className="flex flex-wrap justify-center gap-6 mt-8">
                {group.roscones.map(r => (
                  <div key={r.id} className={`rounded-2xl border-2 px-10 py-6 ${isWinner ? 'bg-yellow-500 border-yellow-200 text-black' : 'bg-white/10 border-yellow-500/50'}`}>
                    {photos[r.id] && <img src={photos[r.id]} alt="" className="h-[30vh] max-w-full mx-auto mb-4 rounded-xl object-cover" />}
                    <div className="text-4xl md:text-5xl font-bold">{rosconNames[r.id] || `Roscón ${r.id + 1}`}</div>
                    {rosconNames[r.id] && <div className="text-xl opacity-70 mt-1">Roscón {r.id + 1}</div>}
                    <div className="text-3xl font-bold mt-3">{formatAverage(r.average)} <span className="text-lg font-normal opacity-70">de {MAX_RATING} · {r.count} {r.count === 1 ? 'voto' : 'votos'}</span></div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {showOutfit && (
            <div key="outfit" className="tv-pop">
              <div className="text-8xl mb-4">🧥</div>
              <h2 className="text-4xl md:text-5xl font-bold text-green-300">Premio al estilo</h2>
              <div className="text-5xl md:text-7xl font-black mt-6 capitalize">{tvShow.outfits.map(([name]) => name).join(' y ')}</div>
              <p className="text-2xl text-blue-200 mt-4">{tvShow.outfits[0][1]} {tvShow.outfits[0][1] === 1 ? 'voto' : 'votos'}</p>
            </div>
          )}
        </div>

        {revealed.length > 0 && !showOutfit && (
          <div className="flex flex-wrap justify-center gap-2 mb-6 text-sm text-blue-200 relative z-10">
            {revealed.map(g => g.roscones.map(r => (
              <span key={r.id} className="bg-white/10 rounded-full px-3 py-1">{g.position}.º {rosconNames[r.id] || `Roscón ${r.id + 1}`}</span>
            )))}
          </div>
        )}

        <div className="flex justify-center gap-4 relative z-10">
          {tvStep > 0 && <button onClick={() => moveTv(-1)} className="px-5 py-3 rounded-xl border border-white/20 opacity-60 hover:opacity-100">Atrás</button>}
          {tvStep < tvLastStep && <button onClick={() => moveTv(1)} className="bg-yellow-500 hover:bg-yellow-400 text-black font-bold px-8 py-3 rounded-xl text-xl">{nextLabel}</button>}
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
                            onClick={() => setShowNameEditor(!showNameEditor)}
                            className="text-sm bg-blue-700 hover:bg-blue-600 px-3 py-2 rounded flex items-center gap-2 font-bold border border-blue-500"
                        >
                            <Tag className="w-4 h-4" /> {showNameEditor ? "Ocultar" : "Nombres y fotos"}
                        </button>
                        <button 
                            onClick={exportToCSV}
                            className="text-sm bg-green-700 hover:bg-green-600 px-3 py-2 rounded flex items-center gap-2 font-bold border border-green-500"
                        >
                            <Download className="w-4 h-4" /> CSV
                        </button>
                        <button 
                            onClick={resetAllVotes}
                            className="text-sm bg-red-900/80 hover:bg-red-700 px-3 py-2 rounded flex items-center gap-2 font-bold border border-red-500 text-red-100"
                        >
                            <Trash2 className="w-4 h-4" />
                        </button>
                        {isAdminUser && (
                            <button onClick={() => setMode('voting')} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500 flex items-center gap-2">
                                <ArrowLeft className="w-4 h-4" /> Mi votación
                            </button>
                        )}
                        <button onClick={logout} className="text-sm bg-slate-700 px-3 py-2 rounded border border-slate-500">Salir</button>
                    </div>
                </div>

                {/* EDITOR DE NOMBRES (SOLO ADMIN) */}
                {showNameEditor && (
                    <div className="bg-slate-800 p-6 rounded-xl border border-blue-500/50 mb-8 animate-in slide-in-from-top-4">
                        <h2 className="text-lg font-bold text-blue-300 mb-1 flex items-center gap-2"><Edit3 className="w-5 h-5"/> Nombres y fotos</h2>
                        <p className="text-xs text-slate-400 mb-4">Los nombres solo se ven aquí y en el modo tele. Las fotos las ven todos al votar y se guardan al elegirlas: que no salga la caja ni la marca.</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                            {rosconNames.map((name, i) => (
                                <div key={i} className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-400 w-16">Roscón {i+1}</span>
                                    <input 
                                        type="text" 
                                        value={name}
                                        onChange={(e) => handleRosconNameChange(i, e.target.value)}
                                        placeholder={`Ej: Mercadona...`}
                                        className="flex-1 min-w-0 bg-slate-900 border border-slate-600 rounded px-3 py-2 text-sm text-white focus:border-blue-400 outline-none"
                                    />
                                    {photoButton(i, 'w-10 h-10')}
                                    <label className={`shrink-0 p-2 rounded border border-slate-600 bg-slate-700 hover:bg-slate-600 focus-within:border-blue-400 ${uploadingPhoto === null ? 'cursor-pointer' : 'opacity-50'}`}>
                                        {uploadingPhoto === i ? <span className="text-xs">Subiendo...</span> : <Camera className="w-5 h-5" />}
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="sr-only"
                                            aria-label={`${photos[i] ? 'Cambiar' : 'Añadir'} foto del Roscón ${i + 1}`}
                                            disabled={uploadingPhoto !== null}
                                            onChange={(e) => { uploadPhoto(i, e.target.files[0]); e.target.value = ''; }}
                                        />
                                    </label>
                                    {photos[i] && (
                                        <button type="button" onClick={() => removePhoto(i)} aria-label={`Quitar foto del Roscón ${i + 1}`} className="shrink-0 text-slate-400 hover:text-red-400">
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                        <button 
                            onClick={saveRosconNames}
                            disabled={!namesLoaded}
                            className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold py-2 rounded transition-colors"
                        >
                            {namesLoaded ? 'GUARDAR NOMBRES' : 'CARGANDO...'}
                        </button>
                    </div>
                )}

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
                                                    {/* Mostrar nombre asignado si existe */}
                                                    {rosconNames[r.id] && (
                                                        <span className="ml-2 text-yellow-300 font-normal italic text-sm">
                                                            — {rosconNames[r.id]}
                                                        </span>
                                                    )}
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
        {photoZoom}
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
                {isAdminUser && (
                    <button onClick={() => { flushVotes(); setMode('results'); }} className="text-xs bg-yellow-500 text-black font-bold px-3 py-1 rounded-full">Panel</button>
                )}
                <button onClick={logout} className="text-xs opacity-60 hover:opacity-100">Salir</button>
            </div>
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
                            {photoButton(index, 'w-20 h-20')}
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
                    onClick={saveVotes}
                    className="flex-1 bg-[#8B0000] hover:bg-red-900 text-white font-bold py-3 px-6 rounded-xl shadow-lg flex items-center justify-center gap-2 transition-transform active:scale-95"
                >
                    <Save className="w-5 h-5" /> 
                    <span>GUARDAR AHORA</span>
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

