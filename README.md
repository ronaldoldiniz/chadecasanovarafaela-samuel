# Chá de Casa Nova — Rafaela & Samuel

> **“Um novo lar, uma nova história, o mesmo amor.”**

Aplicação web estática, moderna, elegante, segura e responsiva (Mobile First) para gerenciamento colaborativo da lista de presentes do **Chá de Casa Nova da Rafaela & Samuel**, desenvolvida com **HTML5 semântico, CSS3, JavaScript ES6+ Modules** e **Firebase SDK Modular**, preparada para publicação no **GitHub Pages**.

- **Repositório oficial:** `https://github.com/ronaldoldiniz/chadecasanovarafaela-samuel.git`
- **URL oficial prevista:** `https://ronaldoldiniz.github.io/chadecasanovarafaela-samuel/`
- **Área administrativa prevista:** `https://ronaldoldiniz.github.io/chadecasanovarafaela-samuel/admin.html`

---

## 1. Arquitetura e Tecnologias

- **Frontend estático (zero frameworks pesados):** HTML5 semântico, CSS3 (Grid, Flexbox, CSS Variables), JavaScript ES6+ Modules, Google Fonts (`Playfair Display`, `Poppins`, `Great Vibes`), Lucide Icons, Chart.js (dashboard administrativo) e QRCode.js.
- **Backend / Dados:** Firebase Cloud Firestore (transações atômicas e Realtime Listeners), Firebase Authentication (Anônima transparente para convidados + E-mail e Senha para administradores) e Firestore Security Rules.
- **Hospedagem:** GitHub Pages (branch `main`, raiz do repositório com `.nojekyll` e caminhos estritamente relativos para compatibilidade com `/chadecasanovarafaela-samuel/`).
- **PWA:** `manifest.webmanifest`, `service-worker.js` (cache apenas de assets estáticos, nunca de dados privados/Firestore), ícones `192×192` e `512×512` e página `offline.html`.

### Estratégia de Concorrência e Segurança (`firestore.rules`)

- Todas as reservas e cancelamentos são executados por meio de transações atômicas (`runTransaction`) no Firestore, utilizando um identificador único de operação (`operacaoId`) para impedir duplicidades mesmo em cliques repetidos.
- Cada atualização dos contadores em `presentes/{presenteId}` grava `ultimaOperacaoReservaId` e `ultimaOperacaoTipo` (`'reserva'` ou `'cancelamento'`).
- As **Firestore Security Rules** validam ambos os documentos usando `exists()`, `get()` e `getAfter()`, garantindo que:
  1. Nenhum convidado consiga criar uma reserva sem decrementar atomicamente `quantidadeDisponivel` e incrementar `quantidadeReservada`;
  2. Nenhum convidado consiga manipular contadores do presente sem uma reserva ou cancelamento válido associado ao seu `request.auth.uid`;
  3. A invariante `quantidadeDesejada = quantidadeDisponivel + quantidadeReservada + quantidadeRecebida` permaneça válida em 100% das operações;
  4. Presentes livres gravem atomicamente em `presentes_livres/{id}` (privado) e `presentes_livres_publicos/{id}` (somente nome/quantidade/status, sem dados pessoais).
- **Proteção contra XSS e CSV Formula Injection:** toda renderização de dados de convidados usa nós DOM seguros (`textContent`), sem `innerHTML`, e a exportação CSV sanitiza células iniciadas por `=`, `+`, `-`, `@`, `\t` ou `\r`.

---

## 2. Estrutura de Arquivos

```text
chadecasanovarafaela-samuel/
├── index.html                  # Página inicial de boas-vindas, evento, contagem regressiva e QR Code
├── presentes.html              # Lista de presentes em tempo real, filtros, reserva e presente livre
├── meus-presentes.html         # Consulta e cancelamento das próprias reservas (UID anônimo)
├── admin.html                  # Área administrativa protegida + Dashboard Chart.js
├── privacidade.html            # Política de privacidade e proteção de dados
├── offline.html                # Página de indisponibilidade de conexão (PWA)
├── 404.html                    # Página de erro 404
├── manifest.webmanifest        # Manifesto PWA
├── service-worker.js           # Service Worker (cache apenas de arquivos estáticos)
├── firebase.json               # Configuração Firebase + Emulator Suite
├── .firebaserc                 # Vínculo oficial ao projeto cha-casa-nova-e8106
├── firestore.rules             # Regras de segurança com getAfter() e menor privilégio
├── firestore.indexes.json      # Índices compostos do Cloud Firestore
├── .nojekyll                   # Habilita entrega direta pelo GitHub Pages
├── .gitignore
├── README.md
├── assets/
│   ├── css/                    # global.css, home.css, presentes.css, admin.css, responsive.css
│   ├── js/                     # firebase-config.js, auth.js, app.js, presentes.js, reservas.js,
│   │                           # presentes-livres.js, meus-presentes.js, admin.js, dashboard.js,
│   │                           # categorias.js, configuracoes.js, utils.js
│   ├── images/                 # casal/, presentes/, backgrounds/, compartilhamento/
│   └── icons/                  # favicon.svg, icon-192.png, icon-512.png
├── data/
│   └── presentes-iniciais.json # 9 categorias + 85 sugestões iniciais (1 un., sem preços/links)
└── tests/
    ├── README.md
    ├── package.json
    ├── business-and-concurrency.test.js
    └── firestore-rules.test.js
```

---

## 3. Configuração do Projeto Oficial no Firebase (`cha-casa-nova-e8106`)

> Utilize sempre o **plano gratuito Spark** do Firebase no projeto já registrado **`cha-casa-nova-e8106`** (não crie outro projeto e não habilite faturamento). Firebase Analytics e Firebase Storage não são utilizados neste escopo.

1. **Acessar o Firebase Console:** entre em [https://console.firebase.google.com/project/cha-casa-nova-e8106](https://console.firebase.google.com/project/cha-casa-nova-e8106) com a conta proprietária do projeto.
2. **Conferir projeto e app web já configurados:** a configuração oficial já está centralizada em [assets/js/firebase-config.js](assets/js/firebase-config.js) (Firebase SDK modular `11.3.1` via CDN) e o CLI está vinculado exclusivamente ao projeto `cha-casa-nova-e8106` em [.firebaserc](.firebaserc).
3. **Criar/verificar o Cloud Firestore:** em **Criação → Firestore Database**, certifique-se de que o banco esteja ativo em **modo de produção**.
4. **Habilitar Firebase Authentication:** em **Criação → Authentication → Sign-in method**, ative:
   - **Anônimo** (para reservas transparentes dos convidados);
   - **E-mail/senha** (exclusivo para a área administrativa).
5. **Configurar domínios autorizados:** em **Authentication → Settings → Authorized domains**, garanta que `ronaldoldiniz.github.io` esteja autorizado (além de `localhost` para testes locais).
6. **Criar os usuários administrativos:** em **Authentication → Users → Adicionar usuário**, cadastre as contas de **Rafaela** e **Samuel** e anote os respectivos **UIDs**.
7. **Autorizar os UIDs administrativos no Firestore:** em **Firestore Database → Dados**, crie a coleção `administradores` com um documento por administrador usando o **UID como ID do documento**:
    ```json
    {
      "uid": "UID_DO_USUARIO_NO_AUTH",
      "nome": "Rafaela",
      "email": "rafaela@exemplo.com",
      "ativo": true,
      "criadoEm": "<timestamp atual>"
    }
    ```
8. **Publicar Security Rules e Índices:** publique [firestore.rules](firestore.rules) e [firestore.indexes.json](firestore.indexes.json) pelo Console ou via Firebase CLI (usando `.firebaserc`):
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
9. **Importar categorias e presentes iniciais (idempotente):** faça login em `admin.html`, abra a aba **Presentes** e clique em **Importar lista inicial (85 itens)**. O procedimento exige autenticação administrativa e não duplica itens já cadastrados.
10. **Firebase App Check (opcional):** em **Criação → App Check**, é possível habilitar reCAPTCHA v3 caso deseje proteção adicional contra automação.
11. **Testar a comunicação:** abra a aplicação, verifique o carregamento em tempo real, realize uma reserva de teste, confirme a atualização instantânea em outra aba e cancele em **Meus presentes**.

---

## 4. Publicação no GitHub Pages (Passo a Passo)

> ⚠️ **Atenção:** não compartilhe o link com os convidados antes de configurar o Firebase, publicar as `firestore.rules` e testar uma reserva e um cancelamento.

1. **Clonar o repositório:**
   ```bash
   git clone https://github.com/ronaldoldiniz/chadecasanovarafaela-samuel.git
   cd chadecasanovarafaela-samuel
   ```
2. **Configurar os arquivos localmente:** atualize `assets/js/firebase-config.js` com os dados públicos do seu projeto Firebase.
3. **Executar um servidor HTTP local para desenvolvimento:**
   ```bash
   npx serve .
   ```
   *(ou `python -m http.server 5500` — módulos ES6 exigem servidor HTTP, não `file://`).*
4. **Configurar o Firebase:** siga integralmente os 17 passos da Seção 3 acima.
5. **Realizar commits:**
   ```bash
   git status
   git add .
   git commit -m "Configura credenciais públicas do Firebase para produção"
   ```
6. **Enviar os arquivos ao GitHub:**
   ```bash
   git push -u origin main
   ```
7. **Acessar Settings:** abra o repositório `ronaldoldiniz/chadecasanovarafaela-samuel` no GitHub e clique na aba **Settings**.
8. **Acessar Pages:** no menu lateral esquerdo, clique em **Pages**.
9. **Selecionar publicação a partir da branch:** em **Build and deployment → Source**, selecione **Deploy from a branch**.
10. **Selecionar branch e diretório:** escolha a branch **`main`** e a pasta **`/ (root)`**.
11. **Salvar a configuração:** clique em **Save**. O arquivo `.nojekyll` na raiz garante a publicação direta sem interferência do Jekyll.
12. **Aguardar a publicação:** acompanhe o workflow automático em **Actions** (geralmente 1 a 2 minutos).
13. **Validar o endereço oficial:** acesse `https://ronaldoldiniz.github.io/chadecasanovarafaela-samuel/`.
14. **Testar a aplicação publicada:** valide navegação entre páginas, imagens, módulos JS, reserva/cancelamento em tempo real, área administrativa (`/admin.html`), QR Code, compartilhamento no WhatsApp, PWA e responsividade no celular.

---

## 5. Testes e Resultados Obtidos

Veja os detalhes em [tests/README.md](tests/README.md).

- **Suíte local executada (`node --test tests/business-and-concurrency.test.js`):** valida regras de negócio, normalização, duplicidades, segurança anti-XSS/CSV, fórmulas do Dashboard, simulação de concorrência atômica (10 convidados simultâneos disputando 1 unidade), idempotência, integridade de `data/presentes-iniciais.json` (9 categorias e 85 presentes) e caminhos relativos para GitHub Pages.
- **Suíte Firebase Emulator (`tests/firestore-rules.test.js`):** pronta para execução com `firebase emulators:exec --only firestore "node --test tests/firestore-rules.test.js"` em ambiente com Java (JDK 11+) e Firebase CLI instalados.

