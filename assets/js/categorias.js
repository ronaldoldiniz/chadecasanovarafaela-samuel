/**
 * Leitura em tempo real e gerenciamento administrativo da coleção `categorias`.
 */

import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'https://www.gstatic.com/firebasejs/11.3.1/firebase-firestore.js';
import { db, isFirebaseConfigured } from './firebase-config.js';
import { gerarSlug } from './utils.js';

export const ICONES_CATEGORIAS = [
  { valor: 'utensils-crossed', rotulo: 'Cozinha / Talheres' },
  { valor: 'bed-double', rotulo: 'Quarto / Cama' },
  { valor: 'bath', rotulo: 'Banheiro' },
  { valor: 'sofa', rotulo: 'Sala / Sofá' },
  { valor: 'shirt', rotulo: 'Lavanderia' },
  { valor: 'package', rotulo: 'Organização' },
  { valor: 'flower-2', rotulo: 'Decoração / Plantas' },
  { valor: 'zap', rotulo: 'Eletrodomésticos' },
  { valor: 'sparkles', rotulo: 'Outros / Especiais' },
  { valor: 'gift', rotulo: 'Presente' },
  { valor: 'home', rotulo: 'Casa' },
  { valor: 'heart', rotulo: 'Carinho' },
];

export function observarCategorias(onData, onError) {
  if (!isFirebaseConfigured || !db) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, 'categorias'), orderBy('ordem', 'asc'));
  return onSnapshot(
    q,
    (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(lista);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function salvarCategoriaAdmin({ id, nome, icone, ordem, ativo }) {
  if (!isFirebaseConfigured || !db) throw new Error('Firebase não configurado.');

  const nomeLimpo = String(nome || '').trim();
  if (nomeLimpo.length < 2 || nomeLimpo.length > 80) {
    throw new Error('Informe um nome de categoria entre 2 e 80 caracteres.');
  }

  const docId = id || gerarSlug(nomeLimpo);
  if (!docId) throw new Error('Não foi possível gerar um identificador para a categoria.');

  const payload = {
    id: docId,
    nome: nomeLimpo,
    icone: String(icone || 'gift').trim(),
    ordem: Number.parseInt(String(ordem ?? 10), 10) || 0,
    ativo: Boolean(ativo),
  };

  await setDoc(doc(db, 'categorias', docId), payload, { merge: true });
  return payload;
}

export async function alternarStatusCategoriaAdmin(categoriaId, ativo) {
  if (!isFirebaseConfigured || !db) throw new Error('Firebase não configurado.');
  await updateDoc(doc(db, 'categorias', categoriaId), { ativo: Boolean(ativo) });
}

export async function excluirCategoriaAdmin(categoriaId, presentesVinculadosCount) {
  if (!isFirebaseConfigured || !db) throw new Error('Firebase não configurado.');
  if (presentesVinculadosCount > 0) {
    throw new Error(
      'Esta categoria possui presentes vinculados. Altere a categoria desses itens ou apenas desative a categoria.',
    );
  }
  await deleteDoc(doc(db, 'categorias', categoriaId));
}
