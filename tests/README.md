# Suíte de Testes — Chá de Casa Nova (Rafaela & Samuel)

> Ferramentas Node.js aqui presentes são usadas **exclusivamente no desenvolvimento local** e não fazem parte do ambiente estático publicado no GitHub Pages.

## 1. Testes de Regras de Negócio, Segurança, Concorrência e Integridade (Node nativo)

Não requer instalações adicionais (usa `node:test` nativo do Node.js 20+):

```bash
node --test tests/business-and-concurrency.test.js
```

Cobre:
- Normalização sem acentos e detecção de possíveis duplicidades em presentes livres;
- Bloqueio de URLs perigosas (XSS) e sanitização CSV anti-fórmula;
- Fórmulas oficiais do Dashboard (incluindo divisão por zero);
- Simulação de concorrência (10 convidados simultâneos disputando 1 unidade), idempotência de cliques repetidos, cancelamento, transição para recebido e encerramento de reservas;
- Integridade de `data/presentes-iniciais.json` (9 categorias e 85 presentes) e caminhos relativos para GitHub Pages.

## 2. Testes das Firestore Security Rules no Firebase Emulator Suite

Requer **Java (JDK 11+)** e **Firebase CLI** (`npm install -g firebase-tools`).

1. Instale as dependências locais de teste:
   ```bash
   cd tests
   npm install
   cd ..
   ```
2. Execute a suíte dentro do Emulador do Firestore:
   ```bash
   firebase emulators:exec --only firestore "node --test tests/firestore-rules.test.js"
   ```

Cobre:
- Leitura pública permitida apenas para coleções públicas (`presentes`, `categorias`, `configuracoes`, `presentes_livres_publicos`);
- Bloqueio de leitura pública de `reservas`, `presentes_livres` e `administradores`;
- Bloqueio de auto-promoção administrativa;
- Bloqueio de criação de reserva sem atualização atômica de `presentes` e vice-versa (acoplamento `getAfter()`);
- Reserva atômica válida, bloqueio de reserva de item indisponível, bloqueio de leitura/cancelamento de reserva alheia e bloqueio de cancelamento duplicado.
