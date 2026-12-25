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

## 3. Configuração Completa do Firebase (Passo a Passo)

> Utilize sempre o **plano gratuito Spark** do Firebase. Nenhuma funcionalidade desta aplicação exige faturamento ou Cloud Storage pago.

1. **Acessar o Firebase Console:** entre em [https://console.firebase.google.com/](https://console.firebase.google.com/) com sua conta Google.
2. **Criar um projeto Firebase:** clique em **Adicionar projeto**, informe o nome (ex.: `cha-casa-nova-rafaela-samuel`) e conclua a criação (o Google Analytics é opcional).
3. **Registrar uma aplicação web:** na visão geral do projeto, clique no ícone **Web (`</>`)**, dê um apelido (ex.: `Cha Casa Nova Web`) e registre o app (não é necessário marcar Firebase Hosting).
4. **Obter a configuração pública do Firebase SDK:** copie os valores de `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` e `appId`.
5. **Configurar `assets/js/firebase-config.js`:** abra [assets/js/firebase-config.js](assets/js/firebase-config.js) e substitua os placeholders `SUBSTITUA_PEL...` pelos valores públicos obtidos no passo anterior. *(Nunca insira chaves privadas ou JSON de conta de serviço no repositório.)*
6. **Criar o Cloud Firestore:** no menu lateral, acesse **Criação → Firestore Database → Criar banco de dados**, escolha a região mais próxima (ex.: `southamerica-east1`) e inicie em **modo de produção**.
7. **Habilitar Firebase Authentication:** no menu lateral, acesse **Criação → Authentication → Vamos começar**.
8. **Habilitar autenticação anônima:** na aba **Sign-in method**, clique em **Anônimo**, ative e salve. (Usado de forma transparente para vincular as escolhas dos convidados sem exigir cadastro.)
9. **Habilitar autenticação por e-mail e senha:** ainda em **Sign-in method**, clique em **E-mail/senha**, ative a primeira opção e salve.
10. **Criar os usuários administrativos:** na aba **Users**, clique em **Adicionar usuário** e cadastre os e-mails e senhas de **Rafaela** e **Samuel**. Anote o **UID** gerado para cada conta.
11. **Autorizar os UIDs administrativos no Firestore:** acesse **Firestore Database → Dados**, crie a coleção `administradores` e adicione um documento para cada administrador usando o **UID como ID do documento** com os campos:
    ```json
    {
      "uid": "UID_DO_USUARIO_NO_AUTH",
      "nome": "Rafaela",
      "email": "rafaela@exemplo.com",
      "ativo": true,
      "criadoEm": "<timestamp atual>"
    }
    ```
12. **Configurar e publicar as Security Rules:** acesse **Firestore Database → Regras**, cole o conteúdo integral de [firestore.rules](firestore.rules) e clique em **Publicar** (ou publique via `firebase deploy --only firestore:rules`).
13. **Configurar os índices necessários:** publique [firestore.indexes.json](firestore.indexes.json) via `firebase deploy --only firestore:indexes` ou clique nos links automáticos de criação de índice caso o Console sugira na primeira consulta.
14. **Configurar domínios autorizados no Firebase Authentication:** em **Authentication → Settings → Authorized domains**, adicione `ronaldoldiniz.github.io` (além de `localhost` para testes locais).
15. **Importar categorias e presentes iniciais (idempotente):** faça login em `admin.html`, abra a aba **Presentes** e clique em **Importar lista inicial (85 itens)**. O procedimento é autorizado (exige admin) e idempotente (não duplica itens já cadastrados).
16. **Configurar Firebase App Check (opcional recomendado):** em **Criação → App Check**, registre seu app web com reCAPTCHA v3 para proteção extra contra abuso automatizado, se desejar.
17. **Testar a comunicação:** abra a aplicação localmente ou publicada, verifique se a lista carrega em tempo real, faça uma reserva de teste, confirme a atualização instantânea em outra aba e cancele em **Meus presentes**.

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
