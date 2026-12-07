# Desktop Terminal Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Panel terminal di app desktop Specsight untuk menjalankan Claude Code di folder project.

**Architecture:** Jendela menjadi `BaseWindow` dengan dua `WebContentsView`: editor (UI yang ada, tanpa preload) dan terminal (halaman lokal dengan preload sempit). Pty dipegang main process lewat `node-pty`, dan IPC dipasang pada `webContents.ipc` milik tampilan terminal saja.

**Tech Stack:** Electron 45, `node-pty` 1.1.0, `@xterm/xterm` 6.0.0 (+ addon fit dan web-links), esbuild, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-desktop-terminal-design.md`

## Global Constraints

- Linux. Versi browser dan `server/` tidak berubah.
- Panel: default 480px, minimal 320px, maksimal 60% lebar jendela, strip tertutup 36px.
- Tampilan editor tanpa preload. Halaman tidak bisa memilih folder kerja atau program.
- Shell `$SHELL` sebagai login shell, cwd = induk `.specsight/`.
- Tidak pernah menjalankan `claude` otomatis atau dengan flag lewati izin.
- Shortcut Ctrl+`, salin/tempel Ctrl+Shift+C / Ctrl+Shift+V.
- `node-pty` ada di `optionalDependencies` (dipakai persis versinya). `@xterm/*` di `devDependencies`.

## Review Focus

1. `node-pty` gagal dimuat → panel menampilkan pesan, editor tetap jalan (Task 2).
2. `$SHELL` kosong atau tidak ada → pakai `/bin/bash` (Task 2).
3. Folder project terhapus saat sesi dimulai → pesan error, bukan crash (Task 2).
4. Jendela ditutup saat output deras → tidak ada pengiriman ke webContents yang sudah mati (Task 4).
5. Jendela sempit → lebar panel tetap terjepit dalam batas, editor tidak negatif (Task 1).

---

### Task 1: Fondasi dan logika murni

**Files:**
- Create: `desktop/terminal/layout.ts`, `desktop/terminal/guard.ts`
- Test: `desktop/terminal/layout.test.ts`, `desktop/terminal/guard.test.ts`
- Modify: `package.json`, `skills/specsight/scripts/specsight.sh:26`

**Interfaces (Produces):**
- `COLLAPSED = 36`, `DEFAULT_WIDTH = 480`, `MIN_WIDTH = 320`, `MAX_RATIO = 0.6`
- `panelWidth(requested: number, windowWidth: number, open: boolean): number`
- `splitBounds(width: number, height: number, panel: number): { editor: Rectangle; terminal: Rectangle }` (`Rectangle = {x,y,width,height}`)
- `isExternalLink(url: string): boolean`
- `isBusy(foreground: string, shell: string): boolean`

- [ ] **Step 1: Pasang dependency.** `npm install --save-optional --save-exact node-pty@1.1.0` dan `npm install --save-dev --save-exact @xterm/xterm@6.0.0 @xterm/addon-fit @xterm/addon-web-links`. Verifikasi: `node -e "require('node-pty')"` keluar 0. Bila install script tidak jalan, jalankan manual di `node_modules/node-pty` dan catat langkahnya untuk README.
- [ ] **Step 2: Tulis test yang gagal**

```ts
expect(panelWidth(480, 1440, false)).toBe(36)
expect(panelWidth(480, 1440, true)).toBe(480)
expect(panelWidth(100, 1440, true)).toBe(320)
expect(panelWidth(2000, 1440, true)).toBe(864)
expect(panelWidth(480, 400, true)).toBe(320) // jendela sempit: minimum menang
expect(panelWidth(NaN, 1440, true)).toBe(480)
expect(splitBounds(1440, 900, 480)).toEqual({ editor: { x: 0, y: 0, width: 960, height: 900 }, terminal: { x: 960, y: 0, width: 480, height: 900 } })
expect(splitBounds(300, 900, 320).editor.width).toBe(0)
expect(isExternalLink('https://claude.ai/oauth')).toBe(true)
for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'specsight://open?dir=x', 'bukan url']) expect(isExternalLink(u)).toBe(false)
expect(isBusy('bash', '/bin/bash')).toBe(false)
expect(isBusy('claude', '/bin/bash')).toBe(true)
```

- [ ] **Step 3:** `npx vitest run desktop/terminal` → FAIL.
- [ ] **Step 4:** Implementasikan fungsi-fungsi di atas.
- [ ] **Step 5:** Di `specsight.sh`, awali `npm ci` dengan `ELECTRON_SKIP_BINARY_DOWNLOAD=1` (setup skill memakai browser, tidak butuh binary Electron).
- [ ] **Step 6:** `npx vitest run` → semua PASS. Commit `feat(desktop): terminal panel layout and link rules`.

### Task 2: Sesi pty

**Files:**
- Create: `desktop/terminal/session.ts`
- Test: `desktop/terminal/session.test.ts`

**Interfaces:**
- Consumes: `isBusy`
- Produces:
  - `pickShell(env: NodeJS.ProcessEnv): string`
  - `type Session = { write(data: string): void; resize(cols: number, rows: number): void; busy(): boolean; kill(): void }`
  - `startSession(o: { cwd: string; env: NodeJS.ProcessEnv; cols: number; rows: number; onData(d: string): void; onExit(code: number): void; load?: () => typeof import('node-pty') }): { session: Session } | { error: string }`

- [ ] **Step 1: Test yang gagal**
  - `pickShell({})` → `/bin/bash`; `pickShell({ SHELL: '/tidak/ada' })` → `/bin/bash`.
  - `load` melempar → hasil punya `error` yang memuat `node-pty`.
  - cwd tidak ada → `error` memuat path-nya.
  - Sesi nyata di folder temp: `write('pwd; exit\r')` → output memuat folder itu, lalu `onExit(0)`.
  - `resize(0, 0)` tidak melempar.
- [ ] **Step 2:** Jalankan → FAIL.
- [ ] **Step 3:** Implementasi. Spawn dengan arg `['-l']`, `name: 'xterm-256color'`. Buang variabel `ELECTRON_*` dari env. cols/rows dijepit minimal 1. `kill` aman dipanggil dua kali.
- [ ] **Step 4:** PASS. Commit `feat(desktop): pty session for the terminal panel`.

### Task 3: Halaman terminal, preload, build

**Files:**
- Create: `desktop/terminal/channels.ts`, `desktop/terminal/preload.ts`, `desktop/terminal/page/{index.html,main.ts,style.css}`, `scripts/build-desktop.mjs`, `tsconfig.desktop-page.json`
- Modify: `package.json` (`build:desktop`, `typecheck`), `tsconfig.server.json` (exclude `desktop/terminal/page` dan `preload.ts`)

**Interfaces (Produces):** `window.specsightTerminal: TerminalApi`, didefinisikan di `channels.ts`:

```ts
export type TerminalState = { open: boolean; width: number; project: string }
export type TerminalApi = {
  start(cols: number, rows: number): Promise<{ ok: true } | { ok: false; error: string }>
  restart(cols: number, rows: number): Promise<{ ok: true } | { ok: false; error: string }>
  write(data: string): void
  resize(cols: number, rows: number): void
  toggle(): void
  setWidth(width: number): void
  openLink(url: string): void
  onData(cb: (data: string) => void): void
  onExit(cb: (code: number) => void): void
  onState(cb: (s: TerminalState) => void): void
}
```

Nama channel: `term:start|restart|write|resize|toggle|width|link|data|exit|state`.

- [ ] **Step 1:** Preload memakai `contextBridge` dan hanya mengekspos `TerminalApi`.
- [ ] **Step 2:** Halaman. CSP: `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'`. Strip tertutup berisi satu tombol berlabel aksesibel "Open terminal". Header: nama project, "Run Claude", "Restart", tutup. Teks UI bahasa Inggris, mengikuti app.
  - `start` dipanggil saat panel pertama kali terbuka, setelah `fit`.
  - "Run Claude" mengirim `claude\r`, dan nonaktif setelah ada input apa pun di sesi itu.
  - Setelah exit tampil `[process exited with code N]`; `error` dari start ditampilkan di panel.
  - Handle geser di tepi kiri memanggil `setWidth`.
  - Link lewat addon web-links memanggil `openLink`.
  - Ctrl+Shift+C/V ditangani `attachCustomKeyEventHandler`.
  - Warna latar `#0b0f19`, aksen `#7c3aed`, font JetBrains Mono.
- [ ] **Step 3:** `scripts/build-desktop.mjs` (API esbuild): `main.cjs` (external `electron`, `node-pty`), `terminal/preload.cjs`, `terminal/page.js` + css, salin `index.html` dan `public/fonts/JetBrainsMono-Regular.ttf` ke `dist-desktop/terminal/`.
- [ ] **Step 4:** Verifikasi: `npm run typecheck` bersih; `npm run build:desktop` menghasilkan kelima file. Commit `feat(desktop): terminal page and preload`.

### Task 4: Pasang panel ke jendela

**Files:**
- Create: `desktop/terminal/panel.ts`, `scripts/desktop-smoke.cjs`
- Modify: `desktop/main.ts` (`openProject`, `buildMenu`, `focusAny`, tipe `Project`)

**Interfaces:**
- Consumes: semua dari Task 1–3.
- Produces: `attachTerminalPanel(win: BaseWindow, editor: WebContentsView, projectRoot: string, assets: string): { toggle(): void; busy(): boolean; dispose(): void }`

- [ ] **Step 1: Tulis `scripts/desktop-smoke.cjs`** (jalankan: `npx electron scripts/desktop-smoke.cjs`). Ia memuat bundle asli terhadap project temp, menjawab dialog otomatis lewat env `ANSWER`, lalu memeriksa dan mencetak PASS/FAIL per baris:
  - `editor-has-no-terminal-api`: `typeof window.specsightTerminal` di editor adalah `'undefined'`.
  - `cwd`: setelah toggle, `start`, `write('pwd\r')`, output memuat folder project.
  - `shell-dies-on-close`: pid dari `echo $$` sudah mati setelah jendela ditutup.
  - `busy-cancel`: dengan `sleep 60` berjalan, tutup + Cancel → jendela dan shell masih hidup.
  - `flush-save`: `beforeunload` tiruan yang menyimpan file + `app.quit()`, baik Cancel maupun Close anyway → file tersimpan.
  - `no-send-after-destroy`: tutup saat `yes` berjalan (Close anyway) → tidak ada uncaught exception.
- [ ] **Step 2:** Jalankan → FAIL.
- [ ] **Step 3: `panel.ts`.** Handler dipasang di `view.webContents.ipc`, dan menolak bila `senderFrame` bukan main frame berisi URL halaman lokal. `will-navigate` dan window open ditolak. `openLink` melewati `isExternalLink`. `setIgnoreMenuShortcuts(true)`, dan Ctrl+` ditangani di `before-input-event` tampilan ini. Semua `send` dicek `isDestroyed()`. Restart saat `busy()` meminta konfirmasi. Layout dihitung ulang pada `resize` jendela.
- [ ] **Step 4: `main.ts`.** Ganti `BrowserWindow` dengan `BaseWindow` + view editor. Handler navigasi dan `will-prevent-unload` pindah ke `editor.webContents`. Urutan tutup (BaseWindow tidak menjalankan `beforeunload` sendiri):

```ts
let approved = false
win.on('close', (e) => {
  if (approved) return
  e.preventDefault()
  if (panel.busy() && !confirmCloseBusy(win)) return
  editor.webContents.close({ waitForBeforeUnload: true })
})
editor.webContents.once('destroyed', () => { approved = true; panel.dispose(); if (!win.isDestroyed()) win.destroy() })
```

- [ ] **Step 5: Menu.** `viewMenu` diganti item yang menyasar editor jendela fokus (Reload, DevTools, zoom), ditambah "Terminal" dengan accelerator ``CmdOrCtrl+` ``.
- [ ] **Step 6:** Smoke test → semua PASS (jalankan 3 kali). `npx vitest run`, `npm run typecheck` PASS. Commit `feat(desktop): terminal panel in the project window`.

### Task 5: Packaging dan dokumentasi

**Files:**
- Modify: `package.json` (`build.files`, `build.asarUnpack`), `README.md` (bagian Desktop app)

- [ ] **Step 1:** Sertakan `node_modules/node-pty/**` (dan dependency runtime-nya) dalam paket, `asarUnpack: ["node_modules/node-pty/**"]`; modul lain tetap dikecualikan.
- [ ] **Step 2:** `npm run dist`. Verifikasi: `npx asar list` memuat `node-pty` dan tidak memuat `react`; smoke manual pada `release/linux-unpacked/specsight` bisa membuka sesi.
- [ ] **Step 3:** README: cara membuka terminal, shortcut, salin/tempel, syarat build `node-pty` (g++, make, python3), dan bahwa terminal menjalankan perintah dengan hak akses pengguna.
- [ ] **Step 4:** Commit `build(desktop): package node-pty; document the terminal`.
