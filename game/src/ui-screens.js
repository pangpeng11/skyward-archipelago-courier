// Menus and screens drawn in the DOM over the live 3D world: loading fade, title, mission
// select with best medals, settings, controls help, pause and the post-flight debrief.
import { GAME_TITLE, GAME_SUBTITLE, AIRCRAFT_NAME, KEY_BINDINGS } from './config.js';
import { MISSIONS, loadBestResult } from './missions.js';

function element(tag, className, html) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (html !== undefined) el.innerHTML = html;
  return el;
}

function button(label, onClick, variant = '') {
  const b = element('button', `ui-button ${variant}`, label);
  b.addEventListener('click', onClick);
  return b;
}

function medalBadge(medal) {
  return `<span class="medal medal-${medal ?? 'none'}">${medal && medal !== 'none' ? medal.toUpperCase() : '—'}</span>`;
}

function buildTitleScreen(ui, handlers) {
  const screen = element('section', 'screen title-screen');
  screen.append(
    element('div', 'logo', `<span class="logo-mark">${GAME_TITLE}</span><span class="logo-sub">${GAME_SUBTITLE}</span>`),
    element('p', 'tagline', 'Golden-hour bush flying over a hand-made tropical archipelago.'),
  );
  const menu = element('div', 'menu-column');
  menu.append(
    button('Fly a mission', () => { handlers.click(); ui.show('missions'); }, 'primary'),
    button('Settings', () => { handlers.click(); ui.show('settings'); }),
    button('Controls', () => { handlers.click(); ui.show('help'); }),
  );
  screen.append(menu, element('p', 'footer-note', `${AIRCRAFT_NAME} · original world, art and music generated in code`));
  return screen;
}

function buildMissionSelect(ui, handlers) {
  const screen = element('section', 'screen mission-screen');
  screen.append(element('h2', 'screen-title', 'Choose your sortie'));
  const grid = element('div', 'mission-grid');
  screen.append(grid);
  screen.append(button('Back', () => { handlers.click(); ui.show('title'); }, 'ghost'));
  screen.refresh = () => {
    grid.innerHTML = '';
    MISSIONS.forEach((mission, index) => {
      const best = loadBestResult(mission.id);
      const card = element('article', `mission-card mission-${mission.id}`);
      card.append(
        element('div', 'mission-number', String(index + 1)),
        element('h3', '', mission.title),
        element('p', 'mission-tagline', mission.tagline),
        element('p', 'mission-briefing', mission.briefing),
        element('div', 'mission-best', `Best ${best ? `${best.score.toLocaleString('en-US')} pts` : '—'} ${best?.grade ? `<span class="grade grade-${best.grade} small">${best.grade}</span>` : ''}${medalBadge(best?.medal)}`),
        button('Take off', () => { handlers.click(); handlers.startMission(index); }, 'primary'),
      );
      grid.append(card);
    });
  };
  return screen;
}

function buildSettingsScreen(ui, handlers, settings) {
  const screen = element('section', 'screen settings-screen');
  screen.append(element('h2', 'screen-title', 'Settings'));
  const list = element('div', 'settings-list');
  const toggle = (label, key, values) => {
    const row = element('div', 'setting-row');
    const value = element('button', 'ui-button setting-value');
    const render = () => { value.textContent = values ? values[settings[key]] : (settings[key] ? 'On' : 'Off'); };
    value.addEventListener('click', () => {
      settings[key] = values ? (settings[key] + 1) % values.length : !settings[key];
      render();
      handlers.click();
      handlers.settingsChanged(settings);
    });
    render();
    row.append(element('span', 'setting-label', label), value);
    list.append(row);
  };
  toggle('Graphics quality', 'quality', ['Performance', 'Balanced', 'Beautiful']);
  toggle('Invert pitch (Up = nose up)', 'invertY');
  toggle('Mouse steering', 'mouseSteer');
  toggle('Sound', 'sound');
  screen.append(list, button('Back', () => { handlers.click(); ui.back(); }, 'ghost'));
  return screen;
}

function buildHelpScreen(ui, handlers) {
  const screen = element('section', 'screen help-screen');
  screen.append(element('h2', 'screen-title', 'Flying the Kittiwake'));
  const table = element('div', 'key-table');
  for (const [keys, action] of KEY_BINDINGS) table.append(element('kbd', '', keys), element('span', '', action));
  screen.append(table, element('p', 'help-tip', 'Tips: keep above 60 kt in turns, lower flaps below 90 kt, wheels down for the runway and up for the sea. The PAPI lights show two white and two red on a perfect approach. Shut the engine down (I) on the runway or the water to refuel and repair.'));
  screen.append(button('Back', () => { handlers.click(); ui.back(); }, 'ghost'));
  return screen;
}

function buildPauseScreen(ui, handlers) {
  const screen = element('section', 'screen pause-screen');
  screen.append(element('h2', 'screen-title', 'Paused'));
  const menu = element('div', 'menu-column');
  menu.append(
    button('Resume', () => { handlers.click(); ui.togglePause(); }, 'primary'),
    button('Restart mission', () => { handlers.click(); ui.restartMission(); }),
    button('Controls', () => { handlers.click(); ui.show('help'); }),
    button('Settings', () => { handlers.click(); ui.show('settings'); }),
    button('Mission select', () => { handlers.click(); handlers.quitToMenu(); }),
  );
  const recap = element('div', 'key-recap');
  for (const [keys, action] of KEY_BINDINGS.slice(0, 9)) recap.append(element('kbd', '', keys), element('span', '', action));
  screen.append(menu, recap);
  return screen;
}

// Time, smoothness and accuracy bars behind the sortie grade.
function buildGradeBreakdown(grading) {
  const box = element('div', 'grade-breakdown');
  for (const [label, key] of [['Time', 'time'], ['Smoothness', 'smoothness'], ['Accuracy', 'accuracy']]) {
    const value = grading.parts[key];
    box.append(element('span', 'stat-label', label), element('span', 'grade-bar', `<i style="width:${value}%"></i>`), element('span', 'stat-value', String(value)));
  }
  return box;
}

function buildDebriefScreen(ui, handlers) {
  const screen = element('section', 'screen debrief-screen');
  screen.populate = (outcome) => {
    screen.innerHTML = '';
    screen.append(
      element('p', 'debrief-mission', outcome.missionTitle.toUpperCase()),
      element('h2', `debrief-headline ${outcome.success ? 'success' : 'failure'}`, outcome.headline),
    );
    if (outcome.reason) screen.append(element('p', 'debrief-reason', outcome.reason));
    if (outcome.success) screen.append(element('div', 'debrief-medal', `${outcome.grading ? `<span class="grade grade-${outcome.grading.grade}">${outcome.grading.grade}</span>` : ''}${medalBadge(outcome.medal)}<span class="debrief-score">${outcome.score.toLocaleString('en-US')} pts${outcome.newBest ? ' · NEW BEST' : ''}</span>`));
    if (outcome.grading) screen.append(buildGradeBreakdown(outcome.grading));
    const stats = element('div', 'debrief-stats');
    for (const [label, value] of outcome.stats) stats.append(element('span', 'stat-label', label), element('span', 'stat-value', value));
    const menu = element('div', 'menu-row');
    menu.append(button('Fly again', () => { handlers.click(); ui.restartMission(); }, 'primary'), button('Mission select', () => { handlers.click(); handlers.quitToMenu(); }));
    screen.append(stats, menu);
  };
  return screen;
}

export function createScreens(root, handlers, settings) {
  const screens = {};
  const ui = {
    current: 'title', previous: 'title', paused: false,
    show(name) {
      if (name !== this.current) this.previous = this.current;
      this.current = name;
      if (name === 'missions') screens.missions.refresh();
      for (const [key, s] of Object.entries(screens)) s.classList.toggle('visible', key === name);
      root.classList.toggle('dimmed', name !== 'none' && name !== 'title');
      root.classList.toggle('interactive', name !== 'none');
    },
    back() { this.show(this.paused ? 'pause' : this.previous === this.current ? 'title' : this.previous); },
    hideAll() { this.show('none'); },
    togglePause() {
      if (!handlers.isFlying()) return;
      this.paused = !this.paused;
      handlers.pauseChanged(this.paused);
      this.show(this.paused ? 'pause' : 'none');
    },
    toggleHelp() {
      if (this.current === 'help') { this.show(this.paused ? 'pause' : 'none'); return; }
      if (handlers.isFlying() && !this.paused) { this.paused = true; handlers.pauseChanged(true); }
      this.show('help');
    },
    restartMission() { this.paused = false; handlers.pauseChanged(false); handlers.restart(); this.show('none'); },
    showDebrief(outcome) { screens.debrief.populate(outcome); this.show('debrief'); },
  };
  screens.title = buildTitleScreen(ui, handlers);
  screens.missions = buildMissionSelect(ui, handlers);
  screens.settings = buildSettingsScreen(ui, handlers, settings);
  screens.help = buildHelpScreen(ui, handlers);
  screens.pause = buildPauseScreen(ui, handlers);
  screens.debrief = buildDebriefScreen(ui, handlers);
  for (const s of Object.values(screens)) root.append(s);
  return ui;
}

export function fadeOutLoadingVeil(veil) {
  veil.classList.add('lifted');
  setTimeout(() => veil.remove(), 1200);
}
