import { SB_URL, SB_KEY } from './config.js';
const $ = (s, r = document) => r.querySelector(s), app = $('#app'), okno = $('#okno'), skan = $('#skan'), pasek = $('#pasek');
const e = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
const PEW = { pewne: ['✓', 'Pewne'], prawdopodobne: ['~', 'Prawdopodobne'], poszlaka: ['?', 'Poszlaka'] };
const pew = p => PEW[p] ? p : 'poszlaka', znak = (p, slowo = true) => `<span class="p p-${pew(p)}"><i aria-hidden="true">${PEW[pew(p)][0]}</i>${slowo ? PEW[pew(p)][1] : `<span class="vh">${PEW[pew(p)][1]}</span>`}</span>`;
const data = t => new Date(t).toLocaleString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// ---------- połączenie z bazą (bez bibliotek) ----------
const LS = 'drzewo-sesja', czytaj = () => JSON.parse(localStorage.getItem(LS) || 'null');
let ses = czytaj();
const zapiszSes = j => { ses = j && { at: j.access_token, rt: j.refresh_token, exp: Date.now() + j.expires_in * 1000, id: j.user.id }; ses ? localStorage.setItem(LS, JSON.stringify(ses)) : localStorage.removeItem(LS); };
async function http(metoda, sciezka, tresc, nagl = {}) {
  const plik = tresc instanceof Blob;
  const r = await fetch(SB_URL + sciezka, { method: metoda, body: plik ? tresc : tresc && JSON.stringify(tresc), cache: 'no-store',
    headers: { apikey: SB_KEY, 'Content-Type': plik ? tresc.type : 'application/json', ...(ses && !sciezka.startsWith('/auth/v1/token') && { Authorization: 'Bearer ' + ses.at }), ...nagl } });
  if (r.ok) return r;
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {}
  throw Object.assign(new Error(j.msg || j.message || j.error_description || j.error || t.slice(0, 200) || 'Błąd ' + r.status), { status: r.status, kod: j.error_code || j.code });
}
async function swieza() {                                  // token odświeża jedna karta naraz, reszta bierze gotowy
  if (!ses || ses.exp - Date.now() > 60000) return;
  await navigator.locks.request(LS, async () => {
    ses = czytaj(); if (!ses || ses.exp - Date.now() > 60000) return;
    try { zapiszSes(await (await http('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: ses.rt })).json()); }
    catch (x) { if (x.status >= 400 && x.status < 500 && x.status !== 429) zapiszSes(null); throw x; }
  });
}
async function api(...a) { await swieza(); const t = await (await http(...a)).text(); return t ? JSON.parse(t) : null; }
const R = '/rest/v1/', zwroc = { Prefer: 'return=representation' };

// ---------- stan i odświeżanie co 5 s ----------
let ja = null, wszystko = [], kom = [], konta = [], wersja, ekran = '', filtr = '', otwarte = new Set(), szkice = {}, czeka = false, kolej = Promise.resolve(), wToku = 0;
const osoby = () => wszystko.filter(x => x.kind === 'osoba' && !x.deleted), doki = () => wszystko.filter(x => x.kind === 'dokument' && !x.deleted).sort((a, b) => String(a.data.rok).localeCompare(String(b.data.rok)));
const wez = id => wszystko.find(x => x.id === id), slot = n => osoby().find(x => +x.data.slot === n);
async function sprawdz(sila) {
  try {
    ses = czytaj(); if (!ses) return wejscie();
    const v = await api('POST', R + 'rpc/wersja', {});
    if (v === null) { ja = null; wersja = undefined; wszystko = []; kom = []; konta = []; return poczekalnia(); }
    if (sila || v !== wersja) {
      // ponytail: przy zmianie pobieram całość; baza oddaje najwyżej 1000 wierszy naraz, stronicowanie dopiero, gdy tylu dobijecie
      const [p, i, k] = await Promise.all([api('GET', R + 'profiles?select=*&order=created_at'), api('GET', R + 'items?select=*&order=id'), api('GET', R + 'comments?select=*&order=created_at')]);
      ja = p.find(x => x.id === ses.id); konta = p; wszystko = i; kom = k; wersja = v;
      if (ekran === 'drzewo' && zajete()) { czeka = true; powiedz('Są nowe wpisy.', 'Pokaż'); } else rysuj();
    }
    if (pasek.dataset.siec) cicho();
  } catch (x) { if (!czytaj()) return wejscie(); console.warn(x); if (x.status === 401) localStorage.setItem(LS, JSON.stringify({ ...ses, exp: 0 })); if (!pasek.dataset.siec) { powiedz('Brak połączenia, próbuję dalej…'); pasek.dataset.siec = 1; } if (!ekran) app.innerHTML = '<p class="muted">Brak połączenia. Próbuję dalej…</p>'; }
}
const odswiez = sila => { wToku++; return kolej = kolej.then(() => sprawdz(sila)).finally(() => wToku--); };
const zajete = () => okno.open || skan.open || document.activeElement?.id === 'szukaj' || Object.values(szkice).some(Boolean) && document.activeElement?.tagName === 'TEXTAREA';
let zegar; const cicho = () => { pasek.hidden = true; delete pasek.dataset.siec; };
const powiedz = (t, przycisk, co = 'pokaz') => { clearTimeout(zegar); delete pasek.dataset.siec; pasek.innerHTML = e(t) + (przycisk ? `<button data-a="${co}">${przycisk}</button>` : ''); pasek.hidden = false; if (!przycisk) zegar = setTimeout(() => pasek.dataset.siec || cicho(), 4500); };

// ---------- wejście ----------
const BLEDY = { invalid_credentials: 'Zły mail albo hasło.', user_already_exists: 'Ten mail ma już konto. Zaloguj się.', email_exists: 'Ten mail ma już konto. Zaloguj się.', weak_password: 'Hasło jest za słabe. Wybierz dłuższe.', over_request_rate_limit: 'Za dużo prób. Spróbuj za kilka minut.', email_address_invalid: 'Sprawdź adres mail.' };
const pole = (n, t, inne = '') => `<label>${t}<input name="${n}" required ${inne}></label>`;
function wejscie(rej) {
  const tryb = rej ? 'rejestracja' : 'logowanie'; if (ekran === tryb || (rej === undefined && ekran === 'rejestracja')) return; ekran = tryb; ja = null; wszystko = []; kom = []; konta = []; wersja = undefined; okno.close(); skan.close(); obrazy.forEach(u => u.then(URL.revokeObjectURL, () => {})); obrazy.clear();
  document.body.classList.remove('widoki'); app.innerHTML = `<div class="wej"><p class="eyebrow">Strona prywatna</p><h1>Drzewo rodziny</h1><form class="card" data-f="${tryb}" style="margin-top:18px">
    ${rej ? pole('first_name', 'Imię', 'autocomplete="given-name" maxlength="60"') + pole('last_name', 'Nazwisko', 'autocomplete="family-name" maxlength="60"') + pole('phone', 'Telefon', 'type="tel" autocomplete="tel" maxlength="30"') : ''}
    ${pole('email', 'Mail', 'type="email" autocomplete="email"')}${pole('password', rej ? 'Wymyśl hasło (min. 8 znaków)' : 'Hasło', `type="password" ${rej ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}`)}
    <p class="blad" role="alert" hidden></p><div class="btns"><button class="btn pri">${rej ? 'Załóż konto' : 'Zaloguj się'}</button><button type="button" class="btn" data-a="${rej ? 'log' : 'rej'}">${rej ? 'Mam już konto' : 'Zarejestruj się'}</button></div></form>
    <p class="muted small">${rej ? 'Po rejestracji właściciel strony musi Cię wpuścić. Mail i telefon widzi tylko on.' : 'Nie pamiętasz hasła? Napisz do właściciela strony: usunie stare konto i założysz nowe. Twoje wpisy zostaną.'}</p></div>`;
}
function poczekalnia() {
  if (ekran === 'czeka') return; ekran = 'czeka'; okno.close(); skan.close(); document.body.classList.remove('widoki');
  app.innerHTML = `<div class="wej"><p class="eyebrow">Konto założone</p><h1>Jeszcze chwila</h1><div class="card uwaga" style="margin-top:18px"><p><b>Czekasz na wpuszczenie.</b></p><p>Daj znać właścicielowi strony, że konto jest gotowe. Gdy Cię wpuści, drzewo otworzy się tu samo.</p></div><button class="btn" data-a="wyloguj">Wyloguj</button></div>`;
}

// ---------- rysowanie ----------
const KTO = n => n === 1 ? '' : n === 2 ? 'tata' : n === 3 ? 'mama' : (n % 2 ? 'mama' : 'tata') + ': ' + (slot(n >> 1)?.data.imie || '?');
const wpisy = id => kom.filter(k => k.item_id === id && !k.deleted);
const komentarze = (id, tytul = 'Komentarze i poszlaki') => `<div class="kom"><h4>${tytul}</h4><ul>${wpisy(id).map(k => `<li class="${k.kind}">${k.kind === 'poszlaka' ? znak('poszlaka') + '<br>' : ''}${e(k.body)}<small><span>${e(k.author_name)} · ${data(k.created_at)}</span>${ja.is_owner ? `<button class="lnk" data-a="kom-kosz" data-id="${k.id}">Do kosza</button>` : ''}</small></li>`).join('')}</ul>
  <form data-f="kom" data-id="${e(id)}"><textarea name="body" required maxlength="4000" aria-label="Treść wpisu" placeholder="Co wiesz i skąd to wiesz?">${e(szkice[id])}</textarea><div><label><input type="radio" name="kind" value="komentarz" checked>Komentarz</label><label><input type="radio" name="kind" value="poszlaka">Poszlaka</label><button class="btn">Dodaj</button></div></form></div>`;
const kafel = d => `<button class="dok s-${pew(d.data.pewnosc)}" data-a="skan" data-id="${e(d.id)}"><img alt="" data-skan="${e(d.data.mini || '')}"><span><b>${e(d.data.tytul)}</b>${znak(d.data.pewnosc)}</span></button>`;
function karta(x) {
  const d = x.data, moje = doki().filter(k => (k.data.osoby || []).includes(x.id)), ile = wpisy(x.id).length;
  return `<details class="os s-${pew(d.pewnosc)}" id="o-${e(x.id)}" ${otwarte.has(x.id) ? 'open' : ''}><summary>${znak(d.pewnosc, false)}<span class="nm"><b>${e(d.imie)}</b><small>${e([zycie(d), d.kim].filter(Boolean).join(' · '))}</small></span>${ile ? `<span class="ile" title="Komentarze i poszlaki">${ile}</span>` : ''}</summary>
  <div class="tresc"><dl>${(d.fakty || []).map(f => `<div class="fakt s-${pew(f.p)}"><dt>${e(f.t)}${znak(f.p)}</dt><dd>${e(f.w)}${f.z ? `<small>Źródło: ${e(f.z)}</small>` : ''}</dd></div>`).join('')}</dl>${d.notatka ? `<p style="margin-top:10px;white-space:pre-wrap">${e(d.notatka)}</p>` : ''}
  ${moje.length ? `<h4>Dokumenty</h4><div class="doki">${moje.map(kafel).join('')}</div>` : ''}${komentarze(x.id)}
  ${ja.is_owner ? `<div class="btns"><button class="btn" data-a="edytuj" data-id="${e(x.id)}">Edytuj</button>${d.miejsce === 'kandydat' ? '' : `<button class="btn" data-a="krewny" data-id="${e(x.id)}">Dodaj krewnego</button>`}<button class="btn" data-a="historia" data-id="${e(x.id)}">Historia</button><button class="btn zle" data-a="kosz" data-id="${e(x.id)}">Do kosza</button></div>` : ''}</div></details>`;
}
const plus = (n, t) => ja.is_owner ? `<button data-a="nowa" data-slot="${n}">${t}</button>` : '';
function galaz(n) {
  const x = slot(n); if (!x) return '';
  const t = 2 * n, m = t + 1, im = x.data.imie.split(' ')[0];
  const wyzej = slot(t) || slot(m) ? [[t, 'Tata'], [m, 'Mama']].map(([k, s]) => slot(k) ? galaz(k) : `<li><div class="brak"><span>${s} (${e(im)}): jeszcze nie wiemy</span>${plus(k, 'Dodaj')}</div></li>`).join('')
    : `<li><div class="brak"><span>Rodzice (${e(im)}): jeszcze nie wiemy</span><span>${plus(t, 'Dodaj tatę')} ${plus(m, 'Dodaj mamę')}</span></div></li>`;
  return `<li>${karta(x)}<ul>${wyzej}</ul></li>`;
}
const MIES = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const fakt = (d, t) => (d.fakty || []).find(f => f.t === t)?.w || '', dzien = w => { const m = /^(\d{1,2}) (\S+) (\d{4})/.exec(w), i = m ? MIES.indexOf(m[2]) + 1 : 0; return i ? `${m[1].padStart(2, 0)}.${String(i).padStart(2, 0)}.${m[3]}` : ''; };
const urodz = d => dzien(fakt(d, 'Urodzenie')) || /^(?:ur\. )?((?:ok\. )?\d{4})/.exec(d.lata)?.[1];   // pełna data z informacji „Urodzenie”, a gdy jej nie ma, sam rok
const zycie = d => {                                       // urodzenie i śmierć tak dokładnie, jak je znamy; kto nie dożył roku, ma dopisane, ile żył
  const s = fakt(d, 'Śmierć'), u = urodz(d), z = dzien(s) || /^\d{4}/.exec(s)?.[0] || /^(?:ok\. )?\d{4}–(\d{4})$/.exec(d.lata)?.[1], k = /mia(ł|ła) (\d+ (?:dni|tyg|mies)\S*)/.exec(s);
  return (z ? (u === z ? z : u ? `${u} – ${z}` : 'zm. ' + z) : /zm\./.test(d.lata) ? d.lata : u || d.lata || '') + (k ? `, ży${k[1]} ${k[2]}` : '');
};
const DROBNE = /^\(|^(ok\. )?\d/, linie = d => { const [, w, a, b] = d.imie.trim().match(/^(.*?)(?:\s+(?:z\s+d(?:\.|omu)\s+(.+)|\((.+)\)))?$/), i = w.lastIndexOf(' '), pan = a || b; return [i > 0 && w.slice(0, i), w.slice(i + 1), pan && `(${pan})`, urodz(d)].filter(Boolean); };   // imię / nazwisko / (panieńskie) / data urodzenia
const RZYM = { 21: 'XXI', 20: 'XX', 19: 'XIX', 18: 'XVIII', 17: 'XVII', 16: 'XVI', 15: 'XV' };
let lupa = 1;                                              // powiększenie koła; przy 1 widać całe
function wachlarz() {
  const W0 = app.clientWidth - 2 * parseFloat(getComputedStyle(app).paddingLeft), W = W0 * lupa, komp = innerWidth >= 1000, duzy = komp || W >= 900;   // na telefonie w polach są tylko imiona i lata, bo więcej by się nie zmieściło
  const X = W / 2, Y = komp ? lupa * Math.min(W0 / 2, Math.max(W0 * .4, innerHeight - 180, 560)) : X;                       // na komputerze łuk jest spłaszczony, żeby cały mieścił się na ekranie
  const naj = Math.max(1, ...osoby().map(x => +x.data.slot || 0)), G = Math.min(lupa > 1 ? 99 : 6, Math.max(4, Math.floor(Math.log2(naj)))), poza = osoby().filter(x => +x.data.slot >= 2 ** (G + 1)).length;   // bez powiększenia 7 pokoleń: w ósmym pola mają 17 px i napisów nie da się przeczytać
  // wieki: średni rok urodzenia w pokoleniu, a gdy nikt nie ma daty, 30 lat mniej niż pokolenie niżej; kreska z nazwą wieku zamyka pokolenia, które są pod nim
  const wiek = []; for (let g = 0, rok = 2025; g <= G + 1; g++) { const l = osoby().filter(x => Math.floor(Math.log2(x.data.slot)) === g).map(x => +urodz(x.data)?.slice(-4)).filter(Boolean); wiek.push(Math.ceil((rok = l.length ? l.reduce((a, b) => a + b) / l.length : rok - 30) / 100)); }
  const gr = (komp ? .04 : .06) / Math.sqrt(lupa), paski = wiek.slice(0, -1).flatMap((w, g) => g === G || w !== wiek[g + 1] ? [[g, w]] : []), dalej = wiek[G] !== wiek[G + 1];
  const zwin = (r, g) => r * (1 - gr * (paski.length + dalej)) + gr * paski.filter(([b]) => b < g).length;
  const od = g => g < 1 ? 0 : g < 4 ? .12 + (g - 1) * .135 : .39 + (g - 3) * .61 / (G - 2), pkt = (r, k) => `${(X + X * r * Math.cos(k)).toFixed(1)} ${(Y + Y * r * Math.sin(k)).toFixed(1)}`;
  const jeden = n => {
    const g = Math.floor(Math.log2(n)), kat = Math.PI / 2 ** g, a = Math.PI + (n - 2 ** g) * kat, b = a + kat, x = slot(n), r = zwin(od(g), g), R = zwin(od(g + 1), g), sr = (r + R) / 2, s = (a + b) / 2;
    const ksztalt = `M${pkt(r, a)}A${X * r} ${Y * r} 0 0 1 ${pkt(r, b)}L${pkt(R, b)}A${X * R} ${Y * R} 0 0 0 ${pkt(R, a)}Z`;
    if (!x) return `<path class="pusty" d="${ksztalt}"/>`;
    const pl = linie(x.data), warianty = duzy ? [pl, pl.length > 2 && [pl[0] + ' ' + pl[1], ...pl.slice(2)]].filter(Boolean) : [[pl[0], urodz(x.data)?.replace(/^\d\d\.\d\d\./, '')].filter(Boolean)], cx = X * sr * Math.cos(s), cy = Y * sr * Math.sin(s);
    // czy prostokąt napisu (czcionka f, obrót o) leży w polu: 8 punktów brzegu z zapasem 3 px
    const wejdzie = (f, o, l, dl) => [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].every(([i, j]) => {
      const u = i * (dl * f / 2 + 3), v = j * (l.length * f * .54 + 3), px = (cx + u * Math.cos(o) - v * Math.sin(o)) / X, py = (cy + u * Math.sin(o) + v * Math.cos(o)) / Y, q = Math.hypot(px, py), k = Math.atan2(py, px) + 2 * Math.PI;
      return py <= 0 && q >= r && q <= R && k >= a && k <= b;
    });
    // poziomo, wzdłuż łuku albo wzdłuż promienia: wygrywa większa czcionka, przy podobnej ta bliżej poziomu
    // to samo z imieniem i nazwiskiem w jednej linii: w wąskich polach starszych pokoleń napis jest wtedy dwa razy większy
    const [, f, o, l] = warianty.flatMap(l => { const dl = Math.max(...l.map(t => t.length * (DROBNE.test(t) ? .42 : .47))); return [0, Math.atan2(Y * Math.cos(s), -X * Math.sin(s)), Math.atan(Y * Math.sin(s) / (X * Math.cos(s)))].map(o => { let f = Math.max(duzy ? 24 : 13, W / 64); while (f > 4 && !wejdzie(f, o, l, dl)) f *= .97; return [f * (1 + .35 * Math.cos(o)), f, o, l]; }); }).sort((p, q) => q[0] - p[0])[0];
    return `<a href="#o-${e(x.id)}" class="s-${pew(x.data.pewnosc)}" aria-label="${e(x.data.imie)}, ${PEW[pew(x.data.pewnosc)][1].toLowerCase()}"><path d="${ksztalt}"/><text style="font-size:${f.toFixed(1)}px" transform="translate(${(X + cx).toFixed(1)} ${(Y + cy).toFixed(1)}) rotate(${(o * 180 / Math.PI).toFixed(1)})">${l.map((t, i) => `<tspan x="0" y="${((i - (l.length - 1) / 2) * f * 1.08).toFixed(1)}" ${DROBNE.test(t) ? 'class="z-d"' : ''}>${e(t)}</tspan>`).join('')}</text></a>`;
  };
  const luk = r => `M${pkt(r, Math.PI)}${[1.5, 2].map(q => `A${X * r} ${Y * r} 0 0 1 ${pkt(r, Math.PI * q)}`).join('')}`;   // łuk w dwóch ćwiartkach: przy pełnym półkolu zaokrąglenie punktów przesuwa go o kilka px
  const fw = Math.max(Y * gr * .33, 6.5);   // napis z wiekiem; na telefonie nie mniej niż 6,5 px, bo byłby nieczytelny
  const pasek = (r, w, kl) => `<path class="kreska ${kl}" d="${luk(r + gr * .5)}"/><path id="wiek-${w}" class="linia" d="${luk(r + gr * .5 - fw * .35 / Y)}"/>${['tlo" aria-hidden="true', kl].map(k => `<text class="wiek ${k}" style="font-size:${fw.toFixed(1)}px">${[20, 50, 80].map(m => `<textPath href="#wiek-${w}" startOffset="${m}%">${RZYM[w] || w} WIEK</textPath>`).join('')}</text>`).join('')}`;   // „tlo” to biała obwódka pod napisem: przerywa kreskę, a nie zasłania sąsiednich liter
  return `<svg class="wach" style="width:${lupa * 100}%" viewBox="0 0 ${W} ${Y + 2}" role="group" aria-label="Wachlarz przodków. Dotknij pola, żeby przejść do osoby.">${Array.from({ length: 2 ** (G + 1) - 1 }, (_, i) => jeden(i + 1)).join('')}${paski.map(([g, w]) => pasek(zwin(od(g + 1), g), w, '')).join('')}${dalej ? pasek(1 - gr, wiek[G + 1], 'dalej') : ''}</svg>${poza ? `<p class="muted small" style="text-align:center">Widać 7 pokoleń. Najstarszych przodków (${poza}) zobaczysz po powiększeniu koła.</p>` : ''}`;
}
// zmiana powiększenia: osoba spod punktu (x, y) zostaje w tym samym miejscu ekranu, choć pola zmieniają rozmiar
function powieksz(ile, x, y) {
  const o = $('.okienko'), r = o.getBoundingClientRect(), srodek = a => { const p = a.getBoundingClientRect(); return [p.left + p.width / 2, p.top + p.height / 2]; };
  x ??= r.left + r.width / 2; y ??= r.top + r.height / 2;
  const href = document.elementFromPoint(x, y)?.closest('.wach a')?.getAttribute('href'), pole = () => href && $(`.wach a[href="${href}"]`), s = $('.wach').getBoundingClientRect(), bylo = pole() ? srodek(pole()) : [x, y], sl = o.scrollLeft, st = o.scrollTop;
  lupa = Math.min(Math.max(1, 7500 / s.width * lupa), ile < 1.05 ? 1 : ile);
  o.innerHTML = wachlarz(); o.parentNode.classList.toggle('blisko', lupa > 1); o.scrollTo(sl, st);
  const n = $('.wach').getBoundingClientRect(), jest = pole() ? srodek(pole()) : [n.left + (x - s.left) / s.width * n.width, n.top + (y - s.top) / s.height * n.height];
  o.scrollBy(jest[0] - bylo[0], jest[1] - bylo[1]);
}
const ileCzego = (n, a, b, c) => `${n} ${n === 1 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c}`;
const grupy = rodzaj => { const m = new Map(); osoby().filter(x => x.data.miejsce === rodzaj).forEach(x => m.set(x.data.grupa || 'Inne', [...m.get(x.data.grupa || 'Inne') || [], x])); return [...m].map(([g, l]) => `<h3>${e(g)}</h3><div class="lista">${l.sort((a, b) => (a.data.nr || 0) - (b.data.nr || 0)).map(karta).join('')}</div>`).join(''); };
// ---------- boczne gałęzie: blok = jedno rodzeństwo. U góry brat albo siostra i obok mąż lub żona, niżej ich dzieci z małżonkami, pod nimi wnuki ----------
const JA = n => n === 1 ? 'Ty' : n === 2 ? 'Twój tata' : n === 3 ? 'Twoja mama' : n < 8 ? (n % 2 ? 'Twoja babcia' : 'Twój dziadek') : n % 2 ? 'Twoja przodkini' : 'Twój przodek';
const odnosnik = (x, opis) => `<a class="os ref s-${pew(x.data.pewnosc)}" href="#o-${e(x.id)}">${znak(x.data.pewnosc, false)}<span class="nm"><b>${e(x.data.imie)}</b><small>${e([opis, zycie(x.data)].filter(Boolean).join(' · '))}</small></span></a>`;
const potomkowie = x => [x, ...bliscy(x.id, 'para')].flatMap(p => bliscy(p.id, 'dziecko'));
function rodzina(x, glebiej) {                              // karta, obok mąż albo żona, niżej dzieci (i ich dzieci)
  const dz = potomkowie(x), wnuk = y => /^wnu/.test(y.data.kim || y.data.lata);
  return `<div class="dwoje">${[x, ...bliscy(x.id, 'para')].map(karta).join('')}</div>` + [[dz.filter(y => !wnuk(y)), glebiej ? 'Ich dzieci' : 'Dzieci'], [dz.filter(wnuk), 'Wnuki (nie wiemy, po którym dziecku)']].map(([l, t]) => l.length ? `<h5>${t}</h5><ul>${l.map(y => `<li>${rodzina(y, true)}</li>`).join('')}</ul>` : '').join('');
}
function linia(a) {                                         // kolumna Twojego przodka: same odnośniki, pełne karty ma niżej na kole i w drzewie
  const n = +a.data.slot, mal = n > 1 && slot(n ^ 1), dz = (n === 2 || n === 3 ? [slot(1), ...bliscy(slot(1)?.id, 'rodzenstwo')] : [n > 1 && slot(n >> 1)]).filter(Boolean);
  return `<div class="dwoje">${odnosnik(a, JA(n))}${mal ? odnosnik(mal, mal.data.slot % 2 ? 'żona' : 'mąż') : ''}</div>${dz.length ? `<h5>${n > 3 ? 'Dziecko w Twojej linii' : 'Dzieci'}</h5><ul>${dz.map(y => `<li><div class="dwoje">${odnosnik(y, +y.data.slot ? JA(+y.data.slot) : y.data.kim)}</div></li>`).join('')}</ul>` : ''}`;
}
function boczne() {
  const wszyscy = osoby().filter(x => x.data.miejsce === 'boczna').sort((a, b) => (a.data.nr || 0) - (b.data.nr || 0)), objeci = new Set(), m = new Map();
  const obejmij = x => { [x, ...bliscy(x.id, 'para')].forEach(y => objeci.add(y.id)); potomkowie(x).forEach(obejmij); };
  wszyscy.filter(x => x.data.wiez === 'rodzenstwo').forEach(obejmij);
  wszyscy.forEach(x => m.set(x.data.grupa || 'Inne', [...m.get(x.data.grupa || 'Inne') || [], x]));
  return [...m].map(([g, l]) => {
    const rodz = l.filter(x => x.data.wiez === 'rodzenstwo'), przodek = rodz.map(x => wez(x.data.do)).find(a => a && +a.data.slot), kol = [...rodz, ...l.filter(x => !objeci.has(x.id))];
    const spis = [przodek, ...rodz].filter(Boolean), duze = kol.some(x => bliscy(x.id, 'para').length || potomkowie(x).length);
    return { nr: przodek ? +przodek.data.slot : 3.5, html: kol.length ? `<h3>${e(g)}</h3>${duze && spis.length > 2 ? `<p class="imiona">${spis.map(x => `<a href="#o-${e(x.id)}">${e(x.data.imie)}</a>`).join('')}</p>` : ''}<div class="boczne">${przodek ? `<div class="moja">${linia(przodek)}</div>` : ''}${kol.map(x => `<div>${rodzina(x)}</div>`).join('')}</div>` : '' };
  }).sort((a, b) => a.nr - b.nr).map(x => x.html).join('');
}
// ---------- widok „Z rodzeństwem”: każda osoba spoza przodków ma pole wiez (rodzenstwo / dziecko / para) i do (id osoby, której to dotyczy) ----------
let mapa = '';
const WIEZ = { rodzenstwo: 'Brat albo siostra', dziecko: 'Syn albo córka', para: 'Mąż albo żona' };
const bliscy = (id, w) => osoby().filter(x => x.data.wiez === w && x.data.do === id).sort((a, b) => (a.data.nr ?? 99) - (b.data.nr ?? 99));
const wezel = (w, id) => { const d = wez(id).data; return w === 'rodzenstwo' && d.wiez && d.wiez !== 'para' ? [d.wiez, d.do] : w === 'dziecko' && +d.slot > 1 ? ['rodzenstwo', slot(d.slot >> 1).id] : [w, id]; };   // brat wujka = też rodzeństwo mamy; dziecko babci = rodzeństwo mamy
const pole2 = (x, kl = '') => x ? `<a href="#o-${e(x.id)}" class="s-${pew(x.data.pewnosc)}${kl}"><b>${e(x.data.imie)}</b><small>${e(zycie(x.data))}</small></a>` : '<span class="brak">Jeszcze nie wiemy</span>';
function dom(x) {                                          // osoba, pod nią mąż albo żona i dzieci; Twoja linia schodzi tylko przez rodziców, bo dalej jest na kole
  const n = +x.data.slot, dz = n === 2 || n === 3 ? [slot(1), ...bliscy(slot(1).id, 'rodzenstwo')] : bliscy(x.id, 'dziecko');
  return `<li>${pole2(x, n ? ' linia' : '')}${[n > 1 && slot(n ^ 1), ...bliscy(x.id, 'para')].filter(Boolean).map(p => pole2(p, ' malz')).join('')}${dz.length ? `<ul>${dz.map(dom).join('')}</ul>` : ''}</li>`;
}
function rodziny() {
  const l = osoby().filter(x => +x.data.slot && bliscy(x.id, 'rodzenstwo').length).sort((a, b) => a.data.slot - b.data.slot), dalej = l.filter(x => +x.data.slot > 1);
  return `<div class="rodz">${(l.some(x => [2, 3].includes(+x.data.slot)) ? dalej : l).map(x => { const br = bliscy(x.id, 'rodzenstwo'), n = +x.data.slot; return `<h3>${e(br[0].data.grupa || 'Rodzeństwo: ' + x.data.imie)}</h3><div class="para">${pole2(slot(2 * n))}${pole2(slot(2 * n + 1))}</div><ul class="rzadek">${[x, ...br].map(dom).join('')}</ul>`; }).join('') || '<p class="brak">Nie ma jeszcze żadnego rodzeństwa.</p>'}</div>`;
}
// ---------- mapa miejsc: ślady (miejsce, rok, z której informacji) liczy dane-strony.py z kart; gałąź = dziadek albo babcia, od których idzie ta linia ----------
const BARWY = { 4: '#ff7f50', 5: '#cc99ee', 6: '#ffc740', 7: '#4dd0b1' };
let tlo, gal = new Set(), rok = 0, kadr = null, widok, gra = 0, gdzie = '';                 // gal: zaznaczone nazwiska, 4-7 = cała gałąź, tekst = jedno nazwisko, pusto = wszystkie; rok 0 = wszystkie; kadr: środek w km i px na km, null = dopasuj sam
const galaz4 = n => n >> (Math.floor(Math.log2(n)) - 2), rodowe = x => /\((.+)\)$/.exec(x.data.imie)?.[1] || x.data.imie.split(' ').pop();
// końcówki -ska i -ski to jedno nazwisko; matka bez nazwiska w nawiasie = nie wiadomo, jakie miała
const rdzen = x => x.data.slot % 2 && !/\)$/.test(x.data.imie) ? '' : rodowe(x).replace(/(s|c|dz)ka$/, '$1ki');
const wybrany = x => !gal.size || gal.has(galaz4(+x.data.slot)) || gal.has(rdzen(x)), starsi = () => osoby().filter(x => +x.data.slot > 3).sort((a, b) => a.data.slot - b.data.slot);
const nazwiska = () => { const m = new Map(); starsi().forEach(x => { const k = rdzen(x); if (!k) return; const n = m.get(k) || { k, g: galaz4(+x.data.slot), t: rodowe(x), posz: true }; if (n.t !== rodowe(x)) n.t = k; n.posz &&= pew(x.data.pewnosc) === 'poszlaka'; m.set(k, n); }); return m; };
const slady = () => starsi().flatMap(x => (x.data.slady || []).map(s => ({ ...s, os: x, g: galaz4(+x.data.slot) })));
const lata = () => { const l = slady().map(s => s.r).filter(Boolean); return [Math.min(...l), Math.max(...l)]; };
function swiat() {
  const [od, ost] = lata(); if (od > ost) return '';
  const gora = [4, 5, 6, 7].map(slot).filter(Boolean), reszta = [...nazwiska().values()].filter(n => !gora.some(x => rdzen(x) === n.k)).sort((a, b) => a.g - b.g);
  const guzik = (id, t, g, posz) => `<button data-a="gal" data-id="${e(id)}" aria-pressed="${!gal.size || gal.has(id)}"${posz ? ' class="prz" title="Znamy tylko z poszlaki"' : ''}${g ? ` style="--k:${BARWY[g]}"` : ''}>${e(t)}</button>`;
  return `<section><h2>Mapa miejsc</h2><p class="lead">Gdzie Twoi przodkowie się rodzili, mieszkali i gdzie leżą. Nazwisko dziadka albo babci pokazuje całą gałąź, każde inne tylko osoby, które je nosiły. Możesz zaznaczyć kilka naraz. Przerywana ramka: nazwisko znamy tylko z poszlaki.</p><div class="swiat">
  <div class="gal"><div class="tyt"><h3>Nazwiska dziadków</h3>${guzik('', 'Zaznacz wszystkie')}</div><div class="czworo" role="group" aria-label="Nazwiska dziadków">${gora.map(x => guzik(+x.data.slot, rodowe(x), +x.data.slot)).join('')}</div>
    <div class="tyt"><h3>Pozostałe nazwiska (${reszta.length})</h3></div><div class="reszta" role="group" aria-label="Pozostałe nazwiska">${reszta.map(n => guzik(n.k, n.t, n.g, n.posz)).join('')}</div></div>
  <div class="czas"><output id="rok"></output><button data-a="graj"></button><input type="range" id="os" min="${od}" max="${ost}" aria-label="Pokaż ślady do roku"></div>
  <div class="mp"><svg id="plan" role="img" aria-label="Mapa miejsc przodków. Te same miejsca są na liście obok."><g id="tlo"></g><g id="war"></g></svg><div class="zoomy"><button data-a="zoom" data-id="1.6" aria-label="Powiększ" title="Możesz też kręcić kółkiem myszy z wciśniętym Ctrl">+</button><button data-a="zoom" data-id="0.625" aria-label="Pomniejsz">−</button><button data-a="zoom" data-id="0" aria-label="Pokaż wszystko" title="Pokaż wszystko">⤢</button></div></div>
  <div id="spis"></div>
  <p class="opis">Im większe koło, tym więcej przodków. Strzałka łączy kolejne miejsca z życia tej samej osoby: ciągła, gdy oba są pewne, przerywana, gdy któreś jest tylko prawdopodobne. Miejsca, gdzie jest tylko wpis w księdze parafii albo urzędu, mają koło, ale nie mają strzałki.<br>Tło: granice powiatów GUGiK (polska-geojson), rzeki Natural Earth, położenie miejsc © autorzy OpenStreetMap.</p></div></section>`;
}
function rysujMape() {
  const plan = $('#plan'); if (!plan) return;
  if (!tlo) { tlo = {}; fetch('tlo.json').then(r => r.json()).then(j => { tlo = j; rysujMape(); }, () => {}); }
  const W = plan.clientWidth, H = plan.clientHeight, [od, ost] = lata(), R = rok || ost, wsz = slady(), moje = wsz.filter(s => wybrany(s.os)), nn = nazwiska(), teraz = moje.filter(s => s.r ? s.r <= R : R === ost);
  const xs = (moje.length ? moje : wsz).map(s => s.x), ys = (moje.length ? moje : wsz).map(s => s.y), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys);
  widok = kadr || { x: (a + b) / 2, y: (c + d) / 2, k: Math.min((W - Math.min(150, W * .28)) / Math.max(b - a, 20), (H - 110) / Math.max(d - c, 20)) };
  const { k } = widok, gx = x => W / 2 + (x - widok.x) * k, gy = y => H / 2 + (y - widok.y) * k, t = $('#tlo');
  if (tlo.pow && !t.innerHTML) { t.innerHTML = `<path d="${tlo.pow}"/>${Object.values(tlo.rz).map(d => `<path class="rz" d="${d}"/>`).join('')}`; tlo.pkt ||= Object.keys(tlo.rz).map((n, i) => { const p = t.children[i + 1], l = p.getTotalLength(); return [n, Array.from({ length: 40 }, (_, j) => p.getPointAtLength(l * (j + .5) / 40))]; }); }
  t.setAttribute('transform', `translate(${gx(0)} ${gy(0)}) scale(${k})`); plan.parentNode.classList.toggle('blisko', !!kadr);
  // miejsca: ilu różnych przodków ma tu ślad
  const mm = new Map(); teraz.forEach(s => { const m = mm.get(s.m) || { m: s.m, x: gx(s.x), y: gy(s.y), kto: new Map() }; m.kto.set(s.os.id, s.g); mm.set(s.m, m); });
  const lista = [...mm.values()].sort((a, b) => b.kto.size - a.kto.size || a.m.localeCompare(b.m, 'pl')); lista.forEach(m => { m.r = 5 + 2.8 * Math.sqrt(m.kto.size); m.naz = [...new Set(teraz.filter(s => s.m === m.m).map(s => nn.get(rdzen(s.os))?.t).filter(Boolean))]; });
  // strzałki: kolejne miejsca, w których ta sama osoba naprawdę była
  const drogi = new Map(); new Set(teraz.map(s => s.os)).forEach(o => teraz.filter(s => s.os === o && s.d).reduce((a, b) => { if (a && a.m !== b.m) { const kl = [a.m, b.m, b.g].join('>'), d = drogi.get(kl) || { a, b, kto: [] }; d.kto.push(o.data.imie); d.pewna ||= a.p === 'pewne' && b.p === 'pewne'; drogi.set(kl, d); } return b; }, null));
  const groty = [], strzalka = ({ a, b, kto, pewna }) => { const [ax, ay, bx, by] = [gx(a.x), gy(a.y), gx(b.x), gy(b.y)], q = .1 + .05 * (b.g - 3), cx = (ax + bx) / 2 + (by - ay) * q, cy = (ay + by) / 2 - (bx - ax) * q, sx = (ax + 2 * cx + bx) / 4, sy = (ay + 2 * cy + by) / 4; groty.push([sx - 6, sy - 6, sx + 6, sy + 6]); return `<g class="dr" style="--k:${BARWY[b.g]}"><title>${e(`${a.m} → ${b.m}: ${kto.join(', ')}`)}</title><path class="lin${pewna ? '' : ' prz'}" d="M${ax} ${ay}Q${cx} ${cy} ${bx} ${by}"/>${Math.hypot(bx - ax, by - ay) > 44 ? `<path class="gr" d="M-6-5.5L6 0L-6 5.5Z" transform="translate(${sx} ${sy}) rotate(${Math.atan2(by - ay, bx - ax) * 180 / Math.PI})"/>` : ''}</g>`; };
  const kolo = m => { let n = 0; const ile = m.kto.size, p = u => `${m.x + m.r * Math.sin(u * 2 * Math.PI / ile)} ${m.y - m.r * Math.cos(u * 2 * Math.PI / ile)}`, cz = [4, 5, 6, 7].map(g => [g, [...m.kto.values()].filter(x => x === g).length]).filter(x => x[1]); return `<g class="mi${m.m === gdzie ? ' tu' : ''}" data-a="gdzie" data-id="${e(m.m)}"><title>${e(m.m)}: ${ileCzego(ile, 'przodek', 'przodkowie', 'przodków')}. ${e(m.naz.join(', '))}</title>${cz.length < 2 ? `<circle cx="${m.x}" cy="${m.y}" r="${m.r}" fill="${BARWY[cz[0][0]]}"/>` : cz.map(([g, i]) => `<path style="fill:${BARWY[g]}" d="M${m.x} ${m.y}L${p(n)}A${m.r} ${m.r} 0 ${+(i > ile / 2)} 1 ${p(n += i)}Z"/>`).join('')}<circle class="cel" cx="${m.x}" cy="${m.y}" r="${Math.max(m.r, 14)}"/></g>`; };
  // napisy: najpierw miejsca z największą liczbą przodków; napis omija groty strzałek, a gdy się nie da, staje na nich; który i tak się nie mieści, pokaże się po powiększeniu
  const zaj = [[W - 170, H - 62, W, H], [0, H - 40, 170, H], ...lista.map(m => [m.x - m.r, m.y - m.r, m.x + m.r, m.y + m.r])];
  const pusto = (u, v, w, f, zs) => u > 4 && u + w < W - 4 && v > 4 && v + f < H - 4 && !zs.some(z => u < z[2] && u + w > z[0] && v < z[3] && v + f > z[1]);
  const napis = (n, x, y, r, f, kl) => { const w = n.length * f * .54; for (const z0 of [[...zaj, ...groty], zaj]) for (const [u, v] of [[x + r + 5, y - f / 2], [x - r - 5 - w, y - f / 2], [x - w / 2, y + r + 3], [x - w / 2, y - r - 3 - f]]) if (pusto(u, v, w, f, z0)) { zaj.push([u, v, u + w, v + f]); return `<text class="${kl}" x="${u}" y="${v + f * .82}" font-size="${f}">${e(n)}</text>`; } return ''; };
  const linieDrog = [...drogi.values()].map(strzalka).join(''), nazwy = lista.map(m => { const s = napis(m.m, m.x, m.y, m.r, 15, ''); if (s) m.pod = zaj.at(-1); return s; }).join('')
    // nazwiska pod nazwą miejsca: do trzech, tyle, ile się zmieści
    + lista.map(m => { for (let i = m.pod ? Math.min(3, m.naz.length) : 0; i; i--) { const t = m.naz.slice(0, i).join(', ') + (m.naz.length > i ? ` +${m.naz.length - i}` : ''), [u, , , v] = m.pod, w = t.length * 6.6; if (pusto(u, v + 1, w, 13, [...zaj, ...groty])) { zaj.push([u, v + 1, u + w, v + 14]); return `<text class="naz" x="${u}" y="${v + 12}" font-size="12.5">${e(t)}</text>`; } } return ''; }).join('') + (tlo.pkt || []).map(([n, l]) => { for (const p of l) { const s = napis(n, gx(p.x), gy(p.y), 2, 13, 'rz'); if (s) return s; } return ''; }).join('') + Object.entries(tlo.miasta || {}).map(([n, [x, y]]) => { const s = napis(n, gx(x), gy(y), 2, 13, 'mia'); return s && `<circle class="mia" cx="${gx(x)}" cy="${gy(y)}" r="2.5"/>` + s; }).join('');
  const km = [1, 2, 5, 10, 20, 50].find(i => i * k > 55) || 100;
  $('#war').innerHTML = linieDrog + lista.map(kolo).join('') + nazwy + `<path class="skala" d="M14 ${H - 20}v6h${km * k}v-6"/><text x="${22 + km * k}" y="${H - 11}" font-size="13">${km} km</text>`;
  $('#rok').textContent = $('#os').value = R; $('[data-a=graj]').textContent = gra ? 'Zatrzymaj' : 'Odtwórz od ' + (R < ost ? R : od);
  const tu = mm.has(gdzie) && teraz.filter(s => s.m === gdzie), bez = osoby().filter(x => +x.data.slot > 3 && wybrany(x) && !x.data.slady?.length);
  $('#spis').innerHTML = `<h3>${tu ? e(gdzie) : (gal.size ? 'Zaznaczone: ' + e([...gal].map(k => k > 3 ? 'gałąź ' + rodowe(slot(k)) : nn.get(k)?.t || k).join(', ')) : 'Wszystkie nazwiska')}, do ${R} r.</h3>` + (tu ? `<button class="lnk" data-a="gdzie" data-id="">← Wszystkie miejsca</button><ul>${[...new Set(tu.map(s => s.os))].map(o => `<li><a href="#o-${e(o.id)}">${e(o.data.imie)}</a><small>${e(o.data.kim)}</small>${tu.filter(s => s.os === o).map(s => `<p>${znak(s.p, false)}<span>${e(s.co)}: ${e(s.w)}</span></p>`).join('')}</li>`).join('')}</ul>`
    : `<p>Najwięcej przodków łączy się z tymi miejscami:</p><ul>${lista.map(m => `<li><button data-a="gdzie" data-id="${e(m.m)}">${e(m.m)}</button><small>przodków: ${m.kto.size}<br>${e(m.naz.join(', '))}</small></li>`).join('')}</ul>${bez.length ? `<p class="bez"><b>Bez miejsca na mapie: ${bez.length}.</b> Na ich kartach nie ma jeszcze miejscowości: ${bez.map(x => e(x.data.imie)).join(', ')}.</p>` : ''}`);
}
// ---------- kto walczył: pole „wojna” w karcie (w: I albo II, g: grupa, o: opis, dok: dokumenty) liczy dane-strony.py ----------
const WOJNY = { I: 'I wojna światowa (1914–1918)', II: 'II wojna światowa (1939–1945)' }, GRUPY = { walczyl: 'Walczyli', wcieleni: 'Wcieleni przymusowo do wojska niemieckiego', dotknela: 'Nie walczyli, ale wojna ich dotknęła' };
function wojna() {
  const l = osoby().flatMap(x => (x.data.wojna || []).map(z => ({ ...z, x })));
  const wpis = z => `<article class="card">${odnosnik(z.x, z.x.data.kim)}<p>${e(z.o)}</p>${znak(z.p)}<div class="doki">${z.dok.map(wez).filter(d => d && !d.deleted).map(kafel).join('')}</div>${z.dok.length ? '' : '<p class="brak">Dokumentu jeszcze nie mamy.</p>'}</article>`;
  return Object.entries(WOJNY).map(([w, t]) => `<h3>${t}</h3>` + Object.entries(GRUPY).map(([g, n]) => { const k = l.filter(z => z.w === w && z.g === g); return k.length ? `<h4>${n} (${k.length})</h4><div class="wojna">${k.map(wpis).join('')}</div>` : ''; }).join('')).join('');
}
// ---------- układ „Widoki”: pasek zakładek i kropki w czterech kolorach (po dziadkach i babciach) ----------
const KOLOR = { 4: '#d9531e', 5: '#8a46c0', 6: '#a87700', 7: '#008a72' };   // te same gałęzie co na mapie, ciemniejsze, bo tło jest białe
const ZAKLADKI = { rodzina: 'Rodzina', drzewo: 'Drzewo', czas: 'Czas', miejsca: 'Miejsca', rodzenstwo: 'Rodzeństwo', wojna: 'Wojna', dokumenty: 'Dokumenty', szukaj: 'Szukaj' };
let uklad = localStorage.getItem('drzewo-uklad') || 'klasyczny', zak = 'rodzina', fraza = '';
const przelacznik = () => `<span class="uklad" role="group" aria-label="Układ strony">${[['klasyczny', 'Klasyczny'], ['widoki', 'Widoki']].map(([k, t]) => `<button data-a="uklad" data-id="${k}" aria-pressed="${uklad === k}">${t}</button>`).join('')}</span>`;
const pok = n => Math.floor(Math.log2(n)), miejsce01 = n => (n - 2 ** pok(n) + .5) / 2 ** pok(n);   // 0–1: dziecko wypada zawsze między rodzicami
const barwa = n => n > 3 ? KOLOR[galaz4(n)] : '#111';
const przodkowie = () => osoby().filter(x => +x.data.slot).sort((a, b) => a.data.slot - b.data.slot);
const kotwica = x => { let g = 0; for (let i = 0; x && !+x.data.slot && i < 8; i++) { if (x.data.wiez === 'dziecko') g--; x = wez(x.data.do); } return x && +x.data.slot ? { n: +x.data.slot, g } : null; };   // na którym przodku wisi krewny i o ile pokoleń niżej
const krewniacy = () => osoby().filter(x => x.data.miejsce === 'boczna').map(x => ({ x, k: kotwica(x) })).filter(w => w.k);
const kropka = (x, cx, cy, r, n) => `<a href="#o-${e(x.id)}" class="s-${pew(x.data.pewnosc)}" style="--k:${barwa(n)}" aria-label="${e(x.data.imie)}"><circle class="kp" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}"/><title>${e([x.data.imie, zycie(x.data)].filter(Boolean).join(', '))}</title></a>`;
const napis = (t, x, y, f, kl = '') => `<text class="${kl}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${f}">${e(t)}</text>`;
function promieniscie() {                                   // Ty w środku, pokolenia na coraz większych kołach
  const R = [0, 75, 150, 220, 285, 340, 385, 422, 452, 478], xy = (u, r) => [r * Math.cos(u * 2 * Math.PI + Math.PI), r * Math.sin(u * 2 * Math.PI + Math.PI)], promien = n => R[Math.min(pok(n), 9)];
  const kreska = ([a, b], [c, d], n, kl = '') => `<path class="kr ${kl}" style="--k:${barwa(n)}" d="M${a.toFixed(1)} ${b.toFixed(1)}L${c.toFixed(1)} ${d.toFixed(1)}"/>`, gdzie = n => xy(miejsce01(n), promien(n));
  const ile = {}, boczni = krewniacy().map(({ x, k }) => {
    const i = ile[k.n] = (ile[k.n] ?? -1) + 1, kat = miejsce01(k.n) + (i % 7 - 3) / 8 / 2 ** pok(k.n), r = R[Math.min(Math.max(1, pok(k.n) + k.g), 9)] + 16 + 10 * Math.floor(i / 7), p = xy(kat, r);
    return [kreska(gdzie(k.n), p, k.n, 'sl'), kropka(x, p[0], p[1], 2.8, k.n)];
  });
  const l = przodkowie(), n = x => +x.data.slot;
  return `<svg class="wykres" viewBox="-560 -500 1120 1000" role="group" aria-label="Przodkowie i ich rodzeństwo wokół Ciebie">${boczni.map(b => b[0]).join('')}${l.filter(x => n(x) > 1).map(x => kreska(gdzie(n(x) >> 1), gdzie(n(x)), n(x))).join('')}<g class="boczne-kropki">${boczni.map(b => b[1]).join('')}</g>${l.map(x => kropka(x, ...gdzie(n(x)), n(x) < 8 ? 6 : 4, n(x))).join('')}${l.filter(x => n(x) < 8).map(x => { const [a, b] = gdzie(n(x)); return napis(x.data.imie, a, b - 10, n(x) < 4 ? 17 : 15, 'sr'); }).join('')}</svg>`;
}
function drzewem() {                                        // Ty na dole, rodzice i dziadkowie z nazwiskami, starsi jako małe drzewka u góry
  const W = 1200, gx = n => miejsce01(n) * W, gy = g => [545, 395, 265][g] ?? 225 - (g - 3) * 34, l = przodkowie(), jest = new Set(l.map(x => +x.data.slot));
  const linia = n => { const c = n >> 1, g = pok(n), od = gy(g - 1) - 9, dok = gy(g) + (g < 3 ? 78 : 4), sr = (od + dok) / 2; return `<path class="kr" style="--k:${barwa(n)}" d="M${gx(c)} ${od}C${gx(c)} ${sr} ${gx(n)} ${sr} ${gx(n)} ${dok}"/>`; };
  const opis = x => { const n = +x.data.slot, g = pok(n), [a, b] = [gx(n), gy(g)], cz = linie(x.data); if (g > 2) return ''; if (!g) return napis(x.data.imie, a, b + 46, 38, 'sr') + napis(zycie(x.data), a, b + 72, 16, 'sr sz');
    return cz.map((t, i) => napis(t, a, b + 26 + i * (g === 1 ? 19 : 17), g === 1 ? 18 : 16, i === cz.length - 1 && /\d{4}$/.test(t) ? 'sr sz' : 'sr')).join(''); };
  return `<svg class="wykres" viewBox="0 0 ${W} 640" role="group" aria-label="Drzewo przodków">${l.filter(x => +x.data.slot > 1 && jest.has(x.data.slot >> 1)).map(x => linia(+x.data.slot)).join('')}${l.map(x => kropka(x, gx(+x.data.slot), gy(pok(+x.data.slot)), pok(+x.data.slot) < 3 ? 7 : 3.5, +x.data.slot) + opis(x)).join('')}</svg>`;
}
const rokU = d => +urodz(d)?.slice(-4) || 0, rokS = d => +(/\d{4}/.exec(fakt(d, 'Śmierć'))?.[0] || /–(\d{4})/.exec(d.lata)?.[1]) || 0;
function osia() {                                           // kreska = od urodzenia do śmierci; gdy znamy tylko jedną z tych dat, sama kropka
  const w = [...przodkowie().map(x => ({ x, n: +x.data.slot, b: 0 })), ...krewniacy().map(({ x, k }) => ({ x, n: k.n, b: 1 }))].map(v => ({ ...v, u: rokU(v.x.data), s: rokS(v.x.data) })).filter(v => v.u || v.s).sort((p, q) => miejsce01(p.n) - miejsce01(q.n) || p.b - q.b || p.u - q.u);
  if (!w.length) return '<p class="brak">Nie ma jeszcze żadnych dat.</p>';
  const od = Math.floor(Math.min(...w.map(v => v.u || v.s)) / 50) * 50, dzis = new Date().getFullYear(), W = 1200, ys = []; let dol = 26; w.forEach(v => { const h = !v.b && v.n < 8 ? 17 : 7; ys.push(dol + (h - 7) / 2); dol += h; });
  const H = dol + 36, gx = r => 20 + (r - od) / (dzis - od) * (W - 300), gy = i => ys[i], wiersz = new Map(w.map((v, i) => [v.b ? v.x.id : v.n, i]));
  const osie = Array.from({ length: Math.floor((dzis - od) / 50) + 1 }, (_, i) => od + 50 * i).map(r => `<path class="siatka" d="M${gx(r)} 0V${H - 26}"/>${napis(r, gx(r), H - 8, 13, 'sr sz')}${napis(r, gx(r), 12, 13, 'sr sz')}`).join('');
  const zlacza = w.filter(v => !v.b && v.u).flatMap(v => [2 * v.n, 2 * v.n + 1].filter(p => wiersz.has(p)).map(p => `<path class="kr" style="--k:${barwa(p)}" d="M${gx(v.u)} ${gy(wiersz.get(v.n))}V${gy(wiersz.get(p))}"/>`)).join('');
  return `<svg class="wykres wysoki" viewBox="0 0 ${W} ${H}" role="group" aria-label="Oś czasu: kto kiedy żył">${osie}${zlacza}${w.map((v, i) => { const s = v.s || (v.n < 4 && !v.b ? dzis : 0), pelna = v.u && s, a = gx(v.u || v.s), k = `--k:${barwa(v.n)}`;
    return `<a href="#o-${e(v.x.id)}" class="s-${pew(v.x.data.pewnosc)}" style="${k}" aria-label="${e(v.x.data.imie)}">${pelna ? `<path class="zycie${v.b ? ' sl' : ''}" d="M${a} ${gy(i)}H${gx(s)}"/>` : `<circle class="kp" cx="${a}" cy="${gy(i)}" r="${v.b ? 2.5 : 3.5}"/>`}<title>${e([v.x.data.imie, zycie(v.x.data)].filter(Boolean).join(', '))}</title></a>${!v.b && v.n < 8 ? napis(v.x.data.imie, gx(s || v.u || v.s) + 9, gy(i) + 4, 13) : ''}`; }).join('')}</svg>`;
}
const bezOgonkow = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/gi, 'l').toLowerCase();
const wyniki = () => fraza.trim().length < 2 ? '' : osoby().filter(x => bezOgonkow(x.data.imie).includes(bezOgonkow(fraza.trim()))).slice(0, 60).map(x => odnosnik(x, x.data.kim)).join('') || '<p class="brak">Nikogo takiego nie ma.</p>';
const WIDOK = {
  rodzina: promieniscie, drzewo: drzewem, czas: osia, miejsca: () => swiat(),
  rodzenstwo: () => `<h2>Rodzeństwo i boczne gałęzie</h2>${boczne()}`,
  wojna: () => `<h2>Kto walczył na wojnie</h2>${wojna()}`,
  dokumenty: () => `<h2>Dokumenty</h2><div class="doki">${doki().map(kafel).join('')}</div>`,
  szukaj: () => `<label>Szukaj po imieniu albo nazwisku<input id="szukaj" type="search" value="${e(fraza)}" autocomplete="off"></label><div id="wyniki" class="lista">${wyniki()}</div>`,
};
const widoki = czekaja => `<header class="wg"><b>Drzewo rodziny</b><nav aria-label="Widoki">${Object.entries(ZAKLADKI).map(([k, t]) => `<button data-a="zak" data-id="${k}" aria-pressed="${zak === k}">${t}</button>`).join('')}</nav><span>${przelacznik()} <button class="lnk" data-a="wyloguj">Wyloguj</button></span></header>${czekaja}<div class="wg-t">${WIDOK[zak]()}</div>
  <div class="leg">${[4, 5, 6, 7].map(slot).filter(Boolean).map(x => `<span style="--k:${KOLOR[x.data.slot]}"><i></i>${e(x.data.imie)}</span>`).join('')}${['rodzina', 'drzewo'].includes(zak) ? '<span class="muted">pełna kropka: pewne · jaśniejsza: prawdopodobne · pusta: poszlaka</span>' : zak === 'czas' ? '<span class="muted">kreska: od urodzenia do śmierci · kropka: znamy jedną datę · mocna: pewne · jaśniejsza: prawdopodobne · przerywana: poszlaka</span>' : ''}</div>`;
const osobaOkno = id => { const x = wez(id); if (!x) return; otwarte.add(id); okno.innerHTML = `<div class="btns" style="justify-content:flex-end;margin:0 0 8px"><button class="btn" data-a="zamknij">Zamknij</button></div>${karta(x)}`; if (!okno.open) okno.showModal(); okno.scrollTop = 0; obrazki(okno); };
const stopGra = () => { clearInterval(gra); gra = 0; };
function rysuj() {
  ekran = 'drzewo'; czeka = false; if (!pasek.dataset.siec) cicho();
  const krewni = osoby().filter(x => x.data.miejsce !== 'kandydat'), nowi = konta.filter(k => !k.approved), W = ja.is_owner, kosz = [...wszystko, ...kom].filter(x => x.deleted), y = scrollY, ok = $('.okienko'), ks = [ok?.scrollLeft || 0, ok?.scrollTop || 0];
  const czekaja = W && nowi.length ? `<div class="card uwaga" style="margin-top:14px"><h3 style="margin-top:0">Czekają na wpuszczenie: ${nowi.length}</h3>${nowi.map(konto).join('')}</div>` : '';
  document.body.classList.toggle('widoki', uklad === 'widoki');
  if (uklad === 'widoki') { document.body.dataset.f = ''; app.innerHTML = widoki(czekaja); scrollTo({ top: y, behavior: 'instant' }); obrazki(app); return rysujMape(); }
  app.innerHTML = `<header class="gora"><p class="eyebrow"><span>${ileCzego(krewni.length, 'osoba', 'osoby', 'osób')} · ${ileCzego(doki().length, 'dokument', 'dokumenty', 'dokumentów')}</span><span>${przelacznik()} &nbsp; ${W ? '<button class="lnk" data-a="zmiany">Historia zmian</button> &nbsp; ' : ''}<button class="lnk" data-a="wyloguj">Wyloguj</button></span></p><h1>Drzewo rodziny</h1></header>
  ${czekaja}
  <div class="filtr" role="group" aria-label="Pokaż informacje">${[['', 'Wszystko'], ...Object.entries(PEW).map(([k, v]) => [k, k === 'poszlaka' ? 'Poszlaki' : v[1]])].map(([k, t]) => `<button data-a="filtr" data-id="${k}" aria-pressed="${filtr === k}">${k ? znak(k, false) : ''}${t}</button>`).join('')}</div>
  <div class="btns mapa" role="group" aria-label="Widok mapy">${[['', 'Przodkowie'], ['rodz', 'Z rodzeństwem'], ['wojna', 'Kto walczył']].map(([k, t]) => `<button class="btn" data-a="mapa" data-id="${k}" aria-pressed="${mapa === k}">${t}</button>`).join('')}${W && mapa === 'rodz' ? '<button class="btn pri" data-a="krewny">Dodaj krewnego</button>' : ''}</div>
  ${mapa === 'wojna' ? wojna() : mapa ? rodziny() : `<div class="kolo${lupa > 1 ? ' blisko' : ''}"><div class="lupa" role="group" aria-label="Powiększenie koła"><button class="btn" data-a="lupa" data-id="1.5" title="Możesz też kręcić kółkiem myszy z wciśniętym Ctrl">+ Powiększ</button><button class="btn" data-a="lupa" data-id="0.667" aria-label="Pomniejsz">−</button><button class="btn" data-a="lupa" data-id="0">Całe koło</button></div><div class="okienko">${wachlarz()}</div></div>`}
  ${swiat()}
  <section class="drzewo"><h2>Drzewo</h2><p class="lead">Każde wcięcie to pokolenie wyżej. Dotknij osoby, żeby zobaczyć szczegóły, dokumenty i komentarze.</p><ul>${galaz(1) || `<li><div class="brak">Pusto. ${W ? 'Wczytaj pliki na dole strony.' : ''}</div></li>`}</ul></section>
  <section><h2>Kuzyni i boczne gałęzie</h2><p class="lead">Każdy blok to jedno rodzeństwo. W ramce brat albo siostra, obok mąż lub żona, niżej ich dzieci, a pod dziećmi wnuki. Żółta belka to Twoja prosta linia. Dotknij osoby, żeby zobaczyć szczegóły. Dzieci rodzeństwa mamy i taty to Twoi kuzyni.</p>${boczne()}</section>
  <section><h2>Tropy do sprawdzenia</h2><p class="lead">Kandydaci z ksiąg. Pasują częściowo, więc nie ma ich w drzewie.</p>${grupy('kandydat')}</section>
  <section><h2>Dokumenty</h2><p class="lead">Skan i tłumaczenie obok siebie.</p><div class="doki">${doki().map(kafel).join('')}</div>${W ? '<div class="btns"><button class="btn" data-a="nowy-dok">Dodaj dokument</button></div>' : ''}</section>
  <section><h2>Dopisz coś od siebie</h2><p class="lead">Dla informacji, które nie pasują do żadnej osoby powyżej.</p>${komentarze('ogolne', 'Wpisy ogólne')}</section>
  ${W ? `<section><h2>Tylko dla Ciebie</h2><div class="btns" style="margin:0 0 14px"><button class="btn" data-a="nowa">Dodaj osobę</button></div>
    <details class="pan" data-p="konta"><summary>Osoby z dostępem (${konta.length - nowi.length})</summary>${konta.filter(k => k.approved).map(konto).join('')}</details>
    <details class="pan" data-p="kosz"><summary>Kosz (${kosz.length})</summary>${kosz.map(x => `<div class="brak" style="margin-top:8px"><span>${e(x.data ? x.data.imie || x.data.tytul : x.author_name + ': ' + x.body.slice(0, 90))}</span><button data-a="${x.data ? 'przywroc' : 'kom-wroc'}" data-id="${e(x.id)}">Przywróć</button></div>`).join('') || '<p class="muted">Pusty.</p>'}</details>
    <details class="pan" data-p="pliki"><summary>Pliki i kopia</summary><p class="small">Wczytaj z folderu <b>drzewo-genealogiczne</b>: zaznacz plik drzewo.json i skany. Wpisów poprawionych przez Ciebie na stronie wczytywanie nie zmienia.</p><div class="btns"><label class="btn pri" style="margin:0">Wczytaj pliki<input type="file" id="wczytaj" multiple accept=".json,.jpg,.jpeg,.png,.webp" style="position:absolute;opacity:0;width:1px;height:1px"></label><button class="btn" data-a="kopia">Pobierz kopię</button></div><p id="wynik" class="small" role="status" style="white-space:pre-wrap;margin-top:10px"></p></details></section>` : ''}`;
  document.body.dataset.f = filtr; app.querySelectorAll('.pan').forEach(p => p.open = otwarte.has('pan-' + p.dataset.p)); scrollTo({ top: y, behavior: 'instant' }); obrazki(app); $('.okienko')?.scrollTo(...ks); rysujMape();
}
const konto = k => `<div class="brak" style="margin-top:8px;color:var(--ink);border-style:solid"><span><b>${e(k.first_name)} ${e(k.last_name)}</b><br><span class="small">${e(k.email)} · ${e(k.phone)}</span></span>${k.is_owner ? '<span class="muted">właściciel</span>' : `<span>${k.approved ? `<button data-a="odbierz" data-id="${k.id}">Odbierz dostęp</button>` : `<button class="btn pri" style="text-decoration:none;color:var(--ink)" data-a="wpusc" data-id="${k.id}">Wpuść</button>`} <button data-a="usun-konto" data-id="${k.id}">Usuń konto</button></span>`}</div>`;

// ---------- skany (prywatne: pobierane z tokenem) ----------
const obrazy = new Map();
const obraz = s => { if (!obrazy.has(s)) { const p = swieza().then(() => http('GET', '/storage/v1/object/authenticated/skany/' + encodeURIComponent(s))).then(r => r.blob()).then(URL.createObjectURL); p.catch(() => obrazy.delete(s)); obrazy.set(s, p); } return obrazy.get(s); };
const widac = new IntersectionObserver(l => l.forEach(x => { if (x.isIntersecting) { widac.unobserve(x.target); obraz(x.target.dataset.skan).then(u => x.target.src = u, () => {}); } }), { rootMargin: '300px' });
const obrazki = r => r.querySelectorAll('img[data-skan]').forEach(i => i.dataset.skan && widac.observe(i));
function otworzSkan(id) {
  const d = wez(id).data; let zoom = 1;
  skan.innerHTML = `<div class="sk"><header><b>${e(d.tytul)}</b><button data-z="0.67" aria-label="Pomniejsz">−</button><button data-z="1.5" aria-label="Powiększ">+</button><button data-a="zamknij" aria-label="Zamknij">×</button></header><div class="obraz" tabindex="0" aria-label="Skan"><p style="color:#fff;padding:16px">Wczytuję skan…</p></div>
    <div class="tekst"><h4>${znak(d.pewnosc)}</h4>${[['Uwagi', d.uwagi], ['Tłumaczenie', d.tlumaczenie], ['Oryginał (odpis)', d.oryginal], ['Źródło', d.zrodlo]].filter(x => x[1]).map(([t, w]) => `<h3>${t}</h3><p class="t">${e(w)}</p>`).join('')}${/^https:\/\//.test(d.link || '') ? `<p style="margin-top:8px"><a href="${e(d.link)}" target="_blank" rel="noopener noreferrer">Otwórz w archiwum</a></p>` : ''}${komentarze(id)}${ja.is_owner ? `<div class="btns"><button class="btn" data-a="edytuj" data-id="${e(id)}">Edytuj</button><button class="btn" data-a="historia" data-id="${e(id)}">Historia</button><button class="btn zle" data-a="kosz" data-id="${e(id)}">Do kosza</button></div>` : ''}</div></div>`;
  const o = $('.obraz', skan); if (!skan.open) skan.showModal();
  const ustaw = (nowy, px = .5, py = .5) => { const i = $('img', o); if (!i) return; nowy = Math.min(8, Math.max(.4, nowy)); const k = nowy / zoom, x = o.scrollLeft + o.clientWidth * px, y = o.scrollTop + o.clientHeight * py; zoom = nowy; i.style.width = zoom * 100 + '%'; o.scrollLeft = x * k - o.clientWidth * px; o.scrollTop = y * k - o.clientHeight * py; };
  if (d.skan) obraz(d.skan).then(u => { o.innerHTML = `<img alt="Skan: ${e(d.tytul)}" src="${u}">`; }, () => o.innerHTML = '<p style="color:#fff;padding:16px">Nie udało się wczytać skanu.</p>'); else o.innerHTML = '<p style="color:#fff;padding:16px">Ten dokument nie ma jeszcze skanu.</p>';
  skan.querySelectorAll('[data-z]').forEach(b => b.onclick = () => ustaw(zoom * b.dataset.z));
  o.ondblclick = v => { const r = o.getBoundingClientRect(); ustaw(zoom > 1 ? 1 : 2.5, (v.clientX - r.left) / r.width, (v.clientY - r.top) / r.height); };
}

// ---------- edycja (tylko właściciel; baza i tak odrzuci każdego innego) ----------
const wybor = (n, t, l, w) => `<label>${t}<select name="${n}">${l.map(([k, s]) => `<option value="${e(k)}" ${String(k) === String(w ?? '') ? 'selected' : ''}>${e(s)}</option>`).join('')}</select></label>`;
const pewWybor = w => wybor('pewnosc', 'Pewność', Object.entries(PEW).map(([k, v]) => [k, v[1]]), pew(w));
const wart = (n, t, w, inne = '') => `<label>${t}<input name="${n}" value="${e(w)}" ${inne}></label>`, tekst = (n, t, w, h = 3) => `<label>${t}<textarea name="${n}" rows="${h}">${e(w)}</textarea></label>`;
const rzad = (f = {}) => `<div class="rzad" data-fakt>${wart('t', 'Co (np. Urodzenie)', f.t)}${wart('w', 'Informacja', f.w)}<div class="dwa">${pewWybor(f.p)}${wart('z', 'Źródło', f.z)}</div><button type="button" class="lnk" data-a="rzad-usun">Usuń tę informację</button></div>`;
function formularz(id, rodzaj, slotNowy, kogo) {
  const x = wez(id), d = x?.data || { pewnosc: kogo === undefined ? 'poszlaka' : 'pewne', slot: slotNowy, miejsce: slotNowy ? '' : 'boczna', ...(kogo !== undefined && { wiez: 'rodzenstwo', do: kogo }) };
  const wolne = osoby().filter(o => +o.data.slot).flatMap(o => [2 * o.data.slot, 2 * o.data.slot + 1]).filter(n => !slot(n));
  const miejsca = [...(x && +d.slot ? [['s' + d.slot, 'Zostaje: ' + (KTO(+d.slot) || 'początek drzewa')]] : []), ...wolne.map(n => ['s' + n, 'W drzewie, ' + KTO(n)]), ['boczna', 'Kuzyni i boczne gałęzie'], ['kandydat', 'Tropy do sprawdzenia'], ...(osoby().length ? [] : [['s1', 'Początek drzewa']])];
  okno.innerHTML = `<form data-f="${rodzaj}" data-id="${e(id || '')}" data-wer="${e(x?.synced_at || '')}"><h2>${x ? 'Edytuj' : rodzaj === 'osoba' ? 'Nowa osoba' : 'Nowy dokument'}</h2>${rodzaj === 'osoba'
    ? wart('imie', 'Imię i nazwisko', d.imie, 'required') + wart('lata', 'Lata (np. 1886–1962)', d.lata) + wart('kim', 'Kim jest (np. prababcia)', d.kim) + pewWybor(d.pewnosc) + wybor('gdzie', 'Miejsce', miejsca, +d.slot ? 's' + d.slot : d.miejsce) + `<div class="wiez">${wybor('wiez', 'Pokrewieństwo', [['', 'nie wiadomo'], ...Object.entries(WIEZ)], d.wiez)}${wybor('do', 'Czyje? (np. czyj brat, syn albo żona)', [['', 'wybierz osobę'], ...osoby().filter(o => o.id !== id && o.data.miejsce !== 'kandydat').sort((a, b) => a.data.imie.localeCompare(b.data.imie, 'pl')).map(o => [o.id, [o.data.imie, o.data.kim || o.data.lata].filter(Boolean).join(', ')])], d.do)}</div>` + wart('grupa', 'Grupa (możesz zostawić pustą)', d.grupa) + `<h4>Informacje</h4><div id="fakty">${(d.fakty || [{}]).map(rzad).join('')}</div><button type="button" class="btn" data-a="rzad-dodaj" style="margin-top:10px">Dodaj informację</button>` + tekst('notatka', 'Notatka', d.notatka)
    : wart('tytul', 'Tytuł', d.tytul, 'required') + wart('rok', 'Rok', d.rok) + pewWybor(d.pewnosc) + `<label>${d.skan ? 'Zmień skan (zostaw puste, żeby nie zmieniać)' : 'Skan'}<br><input type="file" name="plik" accept="image/jpeg,image/png,image/webp"></label><h4>Kogo dotyczy</h4><div class="wyb">${osoby().map(o => `<label><input type="checkbox" name="osoby" value="${e(o.id)}" ${(d.osoby || []).includes(o.id) ? 'checked' : ''}>${e(o.data.imie)}</label>`).join('')}</div>` + tekst('tlumaczenie', 'Tłumaczenie', d.tlumaczenie, 7) + tekst('oryginal', 'Oryginał (odpis)', d.oryginal, 5) + tekst('uwagi', 'Uwagi', d.uwagi) + wart('zrodlo', 'Źródło', d.zrodlo) + wart('link', 'Link do archiwum (https://…)', d.link)}
    <p class="blad" role="alert" hidden></p><div class="btns"><button class="btn pri">Zapisz</button><button type="button" class="btn" data-a="zamknij">Anuluj</button></div></form>`;
  if (!okno.open) okno.showModal(); okno.scrollTop = 0;
}
async function miniatura(plik) {
  const b = await createImageBitmap(plik), k = Math.min(1, 640 / b.width), c = new OffscreenCanvas(b.width * k, b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); return c.convertToBlob({ type: 'image/jpeg', quality: .8 });
}
async function wgrajSkan(id, plik) {                     // nowa nazwa przy każdej zmianie: stary skan zostaje dla Historii
  const s = `${id}-${Date.now()}`, n = { skan: s + '.' + plik.type.split('/')[1].replace('jpeg', 'jpg'), mini: s + '-mini.jpg' };
  await api('POST', '/storage/v1/object/skany/' + n.skan, plik); await api('POST', '/storage/v1/object/skany/' + n.mini, await miniatura(plik)); return n;
}
const zapisz = (id, d, wer) => wer ? api('PATCH', `${R}items?id=eq.${encodeURIComponent(id)}&synced_at=eq.${encodeURIComponent(wer)}`, { data: d }, zwroc).then(r => { if (!r.length) throw new Error('Ten wpis zmienił się w międzyczasie na innym urządzeniu. Zamknij okno i otwórz go jeszcze raz.'); }) : api('POST', R + 'items', { id, kind: d.tytul ? 'dokument' : 'osoba', data: d });
const nowyId = t => (t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/gi, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'wpis') + '-' + Date.now().toString(36);
const uloz = o => Array.isArray(o) ? o.map(uloz) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, uloz(o[k])])) : o, rowne = (a, b) => JSON.stringify(uloz(a)) === JSON.stringify(uloz(b));
async function wczytaj(pliki) {
  const w = $('#wynik'), j = pliki.find(f => f.name.endsWith('.json')); if (!j) return w.textContent = 'Zaznacz też plik drzewo.json.';
  const lista = JSON.parse(await j.text()).wpisy, licz = { nowe: 0, zmienione: 0, 'bez zmian': 0, 'pominięte, bo poprawione na stronie albo w Koszu': 0 }, brak = [];
  for (const [i, p] of lista.entries()) {
    w.textContent = `Wczytuję ${i + 1} z ${lista.length}…`; const { plik, ...d } = p.data, x = wez(p.id);
    if (x && (x.data.reczne || x.deleted)) { licz['pominięte, bo poprawione na stronie albo w Koszu']++; continue; }
    if (x?.data.skan) Object.assign(d, { skan: x.data.skan, mini: x.data.mini });
    if (plik && !d.skan) { const f = pliki.find(f => f.name.normalize() === plik.normalize()); if (f) Object.assign(d, await wgrajSkan(p.id, f)); else brak.push(plik); }
    if (x && rowne(x.data, d)) { licz['bez zmian']++; continue; }
    await zapisz(p.id, d, x?.synced_at); licz[x ? 'zmienione' : 'nowe']++;
  }
  await odswiez(true); $('#wynik').textContent = 'Gotowe. ' + Object.entries(licz).filter(x => x[1]).map(([k, v]) => `${k}: ${v}`).join(', ') + '.' + (brak.length ? `\nBrakuje skanów (zaznacz je i wczytaj jeszcze raz):\n${brak.join('\n')}` : '');
}

// ---------- obsługa ----------
const naPewno = (co, akcja, id) => { okno.innerHTML = `<h2>Przenieść do Kosza?</h2><p style="margin-top:8px"><b>${e(co)}</b></p><div class="btns"><button class="btn pri" data-a="zamknij">Nie, zostaw</button><button class="btn zle" data-a="${akcja}" data-id="${e(id)}">Tak, do Kosza</button></div>`; if (!okno.open) okno.showModal(); };
const POLA = { imie: 'imię i nazwisko', lata: 'lata', kim: 'kim jest', pewnosc: 'pewność', slot: 'miejsce', miejsce: 'miejsce', grupa: 'grupa', wiez: 'pokrewieństwo', do: 'pokrewieństwo', notatka: 'notatka', tytul: 'tytuł', rok: 'rok', skan: 'skan', osoby: 'kogo dotyczy', tlumaczenie: 'tłumaczenie', oryginal: 'oryginał', uwagi: 'uwagi', zrodlo: 'źródło', link: 'link' };
const nowe = (a = [], b = []) => a.filter(x => !b.some(y => rowne(x, y))).map(x => x.t);
const zmienione = (a, b) => { const l = new Set([...nowe(b.fakty, a.fakty), ...nowe(a.fakty, b.fakty), ...Object.keys(POLA).filter(k => !rowne(a[k] || '', b[k] || '')).map(k => POLA[k])]); return l.size ? 'Zmieniono: ' + [...l].join(', ') : ''; };
const A = {
  rej: () => wejscie(true), log: () => wejscie(false), pokaz: () => { okno.close(); skan.close(); rysuj(); }, swieza: () => location.reload(),
  wyloguj: async () => { await http('POST', '/auth/v1/logout?scope=local').catch(() => {}); zapiszSes(null); szkice = {}; otwarte.clear(); wejscie(); },
  filtr: b => { filtr = b.dataset.id; document.body.dataset.f = filtr; app.querySelectorAll('.filtr button').forEach(x => x.setAttribute('aria-pressed', x.dataset.id === filtr)); },
  skan: b => otworzSkan(b.dataset.id), zamknij: b => b.closest('dialog').close(),
  edytuj: b => formularz(b.dataset.id, wez(b.dataset.id).kind), nowa: b => formularz(null, 'osoba', +b.dataset.slot || 0), krewny: b => formularz(null, 'osoba', 0, b.dataset.id || ''), mapa: b => { mapa = b.dataset.id; lupa = 1; rysuj(); }, lupa: b => powieksz(lupa * b.dataset.id), 'nowy-dok': () => formularz(null, 'dokument'),
  uklad: b => { uklad = b.dataset.id; localStorage.setItem('drzewo-uklad', uklad); rysuj(); scrollTo({ top: 0, behavior: 'instant' }); }, zak: b => { zak = b.dataset.id; rysuj(); scrollTo({ top: 0, behavior: 'instant' }); },
  gal: b => { const id = x => +x.dataset.id || x.dataset.id, k = id(b); if (!k) gal.clear(); else gal.delete(k) || gal.add(k); kadr = null; gdzie = ''; app.querySelectorAll('.gal button').forEach(x => x.setAttribute('aria-pressed', !gal.size || gal.has(id(x)))); rysujMape(); },
  gdzie: b => { gdzie = b.dataset.id; const s = b.closest('#spis') && slady().find(s => s.m === gdzie); if (s) kadr = { x: s.x, y: s.y, k: Math.max(widok.k, 9) }; else if (!gdzie) kadr = null; rysujMape(); $('#spis').scrollTop = 0; },
  zoom: b => { kadr = +b.dataset.id ? { ...widok, k: widok.k * b.dataset.id } : null; rysujMape(); },
  graj: () => { const [od, ost] = lata(); if (gra) stopGra(); else { if (!rok || rok >= ost) rok = od; gdzie = ''; gra = setInterval(() => { if (!$('#plan') || ++rok >= ost) { rok = 0; stopGra(); } rysujMape(); }, 70); } rysujMape(); },
  'rzad-dodaj': () => $('#fakty').insertAdjacentHTML('beforeend', rzad()), 'rzad-usun': b => b.closest('.rzad').remove(),
  kosz: b => { const x = wez(b.dataset.id); if (+x.data.slot && (slot(2 * x.data.slot) || slot(2 * x.data.slot + 1))) return powiedz('Najpierw przenieś rodziców tej osoby, inaczej znikną z drzewa.'); naPewno(x.data.imie || x.data.tytul, 'kosz-tak', x.id); },
  'kosz-tak': async b => { await api('PATCH', R + 'items?id=eq.' + encodeURIComponent(b.dataset.id), { deleted: true }); okno.close(); skan.close(); await odswiez(true); powiedz('W Koszu. Cofniesz to w „Historia zmian”.'); },
  przywroc: async b => { const x = wez(b.dataset.id); if (+x.data.slot && slot(+x.data.slot)) return powiedz('To miejsce w drzewie zajmuje już ktoś inny.'); await api('PATCH', R + 'items?id=eq.' + encodeURIComponent(x.id), { deleted: false }); okno.close(); await odswiez(true); powiedz('Przywrócone.'); },
  'kom-kosz': b => { const k = kom.find(k => k.id === b.dataset.id); naPewno(k.author_name + ': ' + k.body.slice(0, 90), 'kom-kosz-tak', k.id); },
  'kom-kosz-tak': async b => { await api('PATCH', R + 'comments?id=eq.' + b.dataset.id, { deleted: true }); okno.close(); document.querySelectorAll(`[data-a=kom-kosz][data-id="${b.dataset.id}"]`).forEach(x => x.closest('li').remove()); await odswiez(true); powiedz('W Koszu. Cofniesz to w „Historia zmian”.'); },
  'kom-wroc': async b => { await api('PATCH', R + 'comments?id=eq.' + b.dataset.id, { deleted: false }); okno.close(); await odswiez(true); powiedz('Przywrócone.'); },
  zmiany: async () => {
    // ponytail: ostatnie 1000 wersji; dalej najstarsza widoczna pokaże się jako „Dodano”
    const h = await api('GET', R + 'items_history?select=*&order=synced_at.desc&limit=1000'), byly = {}, nazwa = k => k.author_name + ': ' + k.body.slice(0, 90);
    const l = [...h, ...wszystko].sort((a, b) => a.synced_at < b.synced_at ? -1 : 1).map(v => {
      const p = byly[v.id]; byly[v.id] = v; const co = !p ? 'Dodano' : v.deleted !== p.deleted ? v.deleted ? 'Do Kosza' : 'Przywrócono' : zmienione(p.data, v.data);
      return co && { t: v.synced_at, co, kto: v.data.imie || v.data.tytul, id: v.id, a: co === 'Do Kosza' ? wez(v.id)?.deleted && ['przywroc', 'Przywróć'] : p && co !== 'Przywrócono' && ['historia', 'Wersje'] };
    }).concat(kom.flatMap(k => [{ t: k.created_at, co: k.kind === 'poszlaka' ? 'Poszlaka' : 'Komentarz', kto: nazwa(k) }, k.deleted && { t: k.synced_at, co: 'Do Kosza', kto: nazwa(k), id: k.id, a: ['kom-wroc', 'Przywróć'] }])).filter(Boolean).sort((a, b) => a.t < b.t ? 1 : -1).slice(0, 100);
    okno.innerHTML = `<h2>Historia zmian</h2><p class="lead">Najnowsze na górze, ostatnie 100.</p><dl>${l.map(z => `<div class="fakt"><dt><span>${data(z.t)}</span>${z.a ? `<button class="lnk" data-a="${z.a[0]}" data-id="${e(z.id)}">${z.a[1]}</button>` : ''}</dt><dd>${e(z.kto)}<small>${e(z.co)}</small></dd></div>`).join('')}</dl><div class="btns"><button class="btn" data-a="zamknij">Zamknij</button></div>`; if (!okno.open) okno.showModal(); okno.scrollTop = 0;
  },
  wpusc: b => api('PATCH', R + 'profiles?id=eq.' + b.dataset.id, { approved: true }).then(() => odswiez(true)), odbierz: b => api('PATCH', R + 'profiles?id=eq.' + b.dataset.id, { approved: false }).then(() => odswiez(true)),
  'usun-konto': b => confirm('Usunąć to konto na stałe? Wpisy tej osoby zostaną z jej podpisem.') && api('POST', R + 'rpc/usun_konto', { kto: b.dataset.id }).then(() => odswiez(true)),
  historia: async b => { const h = await api('GET', `${R}items_history?id=eq.${encodeURIComponent(b.dataset.id)}&order=synced_at.desc&limit=50`); okno.innerHTML = `<h2>Historia</h2>${h.map((v, i) => `<div class="card"><p><b>${data(v.synced_at)}</b>${v.deleted ? ' · w Koszu' : ''}</p><p class="small" style="white-space:pre-wrap">${e(v.data.imie ? [v.data.imie, v.data.lata, v.data.kim, ...(v.data.fakty || []).map(f => `${f.t}: ${f.w}`), v.data.notatka].filter(Boolean).join('\n') : [v.data.tytul, v.data.tlumaczenie?.slice(0, 300)].filter(Boolean).join('\n'))}</p><button class="btn" data-h="${i}" style="margin-top:8px">Przywróć tę wersję</button></div>`).join('') || '<p>Brak wcześniejszych wersji.</p>'}<div class="btns"><button class="btn" data-a="zamknij">Zamknij</button></div>`;
    okno.querySelectorAll('[data-h]').forEach(g => g.onclick = () => proba(async () => { const x = wez(b.dataset.id), st = h[g.dataset.h].data; if (+st.slot && slot(+st.slot) && slot(+st.slot).id !== x.id) throw new Error('To miejsce w drzewie zajmuje już ktoś inny.'); await zapisz(x.id, { ...st, reczne: true }, x.synced_at); okno.close(); skan.close(); await odswiez(true); })); if (!okno.open) okno.showModal(); },
  kopia: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ kopia: new Date().toISOString(), wpisy: wszystko, komentarze: kom }, null, 1)], { type: 'application/json' })); a.download = `drzewo-kopia-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
};
const F = {
  async logowanie(f) { zapiszSes(await (await http('POST', '/auth/v1/token?grant_type=password', { email: f.email.trim(), password: f.password })).json()); await odswiez(true); },
  async rejestracja(f) {
    if (f.phone.replace(/\D/g, '').length < 9) throw new Error('Podaj pełny numer telefonu (co najmniej 9 cyfr).'); if (!f.first_name.trim() || !f.last_name.trim()) throw new Error('Podaj imię i nazwisko.');
    const j = await (await http('POST', '/auth/v1/signup', { email: f.email.trim(), password: f.password, data: { first_name: f.first_name.trim(), last_name: f.last_name.trim(), phone: f.phone.trim() } })).json();
    if (!j.access_token) throw new Error('Konto powstało, ale baza czeka na potwierdzenie maila. Właściciel musi wyłączyć „Confirm email”.'); zapiszSes(j); await odswiez(true);
  },
  async kom(f, el) { const id = el.dataset.id; await api('POST', R + 'comments', { item_id: id, kind: f.kind, body: f.body.trim() }); delete szkice[id]; const wSkanie = skan.open, wOknie = okno.open; el.reset(); document.activeElement?.blur(); await odswiez(true); if (wSkanie) { rysuj(); otworzSkan(id); } else if (wOknie) { rysuj(); osobaOkno(id); } powiedz('Dodane.'); },
  async osoba(f, el) {
    const x = wez(el.dataset.id), s = /^s(\d+)$/.exec(f.gdzie), fakty = [...el.querySelectorAll('[data-fakt]')].map(r => Object.fromEntries([['t', 't'], ['w', 'w'], ['p', 'pewnosc'], ['z', 'z']].map(([k, n]) => [k, $(`[name=${n}]`, r).value.trim()]))).filter(r => r.w);
    if (x && +x.data.slot && !(s && +s[1] === +x.data.slot) && (slot(2 * x.data.slot) || slot(2 * x.data.slot + 1))) throw new Error('Ta osoba ma w drzewie rodziców. Najpierw przenieś ich.');
    if (f.gdzie === 'boczna' && !f.wiez !== !f.do) throw new Error('Wybierz i pokrewieństwo, i osobę, której dotyczy.');
    const [wiez, kto] = f.gdzie === 'boczna' && f.do ? wezel(f.wiez, f.do) : ['', ''], przy = kto && wez(kto).data;
    if (x && kto === x.id) throw new Error('Wybierz inną osobę: to ten sam wpis.');
    const glowna = el.querySelector(':scope > label > [name=pewnosc]').value;
    await zapisz(x?.id || nowyId(f.imie), { ...x?.data, imie: f.imie.trim(), lata: f.lata.trim(), kim: f.kim.trim(), pewnosc: glowna, slot: s ? +s[1] : 0, miejsce: s ? '' : f.gdzie, grupa: f.grupa.trim() || przy && ((wiez === 'rodzenstwo' ? bliscy(kto, wiez)[0]?.data.grupa : przy.grupa) || (+przy.slot === 1 ? 'Twoje rodzeństwo' : 'Rodzeństwo i rodzina: ' + przy.imie)) || '', wiez, do: kto, fakty, notatka: f.notatka.trim(), reczne: true }, el.dataset.wer); okno.close(); await odswiez(true); powiedz('Zapisane.');
  },
  async dokument(f, el) {
    const x = wez(el.dataset.id), id = x?.id || nowyId(f.tytul), plik = el.elements.plik.files[0]; if (f.link && !/^https:\/\//.test(f.link)) throw new Error('Link musi zaczynać się od https://');
    await zapisz(id, { ...x?.data, ...(plik && await wgrajSkan(id, plik)), tytul: f.tytul.trim(), rok: f.rok.trim(), pewnosc: f.pewnosc, osoby: [...el.querySelectorAll('[name=osoby]:checked')].map(o => o.value), tlumaczenie: f.tlumaczenie.trim(), oryginal: f.oryginal.trim(), uwagi: f.uwagi.trim(), zrodlo: f.zrodlo.trim(), link: f.link.trim(), reczne: true }, el.dataset.wer); okno.close(); skan.close(); await odswiez(true); powiedz('Zapisane.');
  },
};
async function proba(f, el) {
  const b = el?.matches('form') ? $('button:not([type=button])', el) : null, p = el?.matches('form') ? $('.blad', el) : null; if (b) b.disabled = true; if (p) p.hidden = true;
  try { await f(); } catch (x) { console.warn(x); const t = BLEDY[x.kod] || x.message; if (p) { p.textContent = t; p.hidden = false; } else powiedz('Nie udało się: ' + t); } finally { if (b?.isConnected) b.disabled = false; }
}
document.addEventListener('click', v => {
  const b = v.target.closest('[data-a]'); if (b) { v.preventDefault(); return proba(() => A[b.dataset.a](b), b); }
  const l = v.target.closest('a[href^="#o-"]'); if (l) { v.preventDefault(); const o = document.getElementById(l.getAttribute('href').slice(1)); if (!o || o.closest('dialog')) return osobaOkno(l.getAttribute('href').slice(3)); o.open = true; o.scrollIntoView({ block: 'start' }); o.classList.remove('mig'); void o.offsetWidth; o.classList.add('mig'); $('summary', o).focus({ preventScroll: true }); }
});
document.addEventListener('submit', v => { v.preventDefault(); const f = v.target; if (F[f.dataset.f]) proba(() => F[f.dataset.f](Object.fromEntries(new FormData(f)), f), f); });
document.addEventListener('input', v => { const f = v.target.closest('form[data-f=kom]'); if (f && v.target.name === 'body') szkice[f.dataset.id] = v.target.value; if (v.target.id === 'szukaj') { fraza = v.target.value; $('#wyniki').innerHTML = wyniki(); } if (v.target.id === 'os') { stopGra(); rok = +v.target.value; rysujMape(); } });
document.addEventListener('change', v => { if (v.target.id === 'wczytaj') { const l = [...v.target.files]; v.target.value = ''; proba(() => wczytaj(l)); } });
document.addEventListener('toggle', v => { const d = v.target, k = d.id?.startsWith('o-') ? d.id.slice(2) : d.dataset?.p && 'pan-' + d.dataset.p; if (k) d.open ? otwarte.add(k) : otwarte.delete(k); if (d.open) obrazki(d); }, true);
for (const d of [okno, skan]) d.addEventListener('close', () => { if (czeka && ekran === 'drzewo' && !okno.open && !skan.open) rysuj(); });
addEventListener('resize', () => { const o = $('.okienko'); if (o) o.innerHTML = wachlarz(); rysujMape(); });
let cel = 0;                                               // powiększenie, do którego dokręciło kółko; rysowanie najwyżej raz na klatkę
app.addEventListener('wheel', v => { if (v.ctrlKey && v.target.closest('.wach')) { v.preventDefault(); const nowe = !cel; cel = (cel || lupa) * Math.exp(-Math.max(-30, Math.min(30, v.deltaY)) / 100); if (nowe) requestAnimationFrame(() => { powieksz(cel, v.clientX, v.clientY); cel = 0; }); } }, { passive: false });
let ciag = null;                                           // przeciąganie powiększonego koła myszą; na telefonie przesuwa się samo palcem
addEventListener('pointerdown', v => { const o = lupa > 1 && v.pointerType === 'mouse' && !v.button && v.target.closest('.wach')?.parentNode; ciag = o && { o, x: v.clientX, y: v.clientY, sl: o.scrollLeft, st: o.scrollTop }; });
addEventListener('pointermove', v => { if (!ciag || !v.buttons) return; const x = v.clientX - ciag.x, y = v.clientY - ciag.y; ciag.ruch ||= Math.hypot(x, y) > 5; if (ciag.ruch) ciag.o.scrollTo(ciag.sl - x, ciag.st - y); });
app.addEventListener('dragstart', v => v.target.closest?.('.wach') && v.preventDefault());
app.addEventListener('click', v => { if (ciag?.ruch && v.target.closest('.wach')) { v.preventDefault(); v.stopPropagation(); } }, true);
// mapa miejsc: przeciąganie i kółko z Ctrl; na telefonie palec przewija stronę, a mapę przesuwa dopiero po powiększeniu
let ruch = null;
app.addEventListener('pointerdown', v => { ruch = v.target.closest('#plan') && !v.button && (kadr || v.pointerType === 'mouse') ? { x: v.clientX, y: v.clientY, od: widok } : null; });
addEventListener('pointermove', v => { if (!ruch || !v.buttons) return; const x = v.clientX - ruch.x, y = v.clientY - ruch.y, w = ruch.od; ruch.byl ||= Math.hypot(x, y) > 5; if (ruch.byl) { kadr = { x: w.x - x / w.k, y: w.y - y / w.k, k: w.k }; rysujMape(); } });
app.addEventListener('click', v => { if (ruch?.byl && v.target.closest('#plan')) { v.preventDefault(); v.stopPropagation(); } }, true);
app.addEventListener('wheel', v => { const p = v.ctrlKey && v.target.closest('#plan'); if (!p) return; v.preventDefault(); const r = p.getBoundingClientRect(), x = v.clientX - r.left - r.width / 2, y = v.clientY - r.top - r.height / 2, w = widok, k = w.k * Math.exp(-Math.max(-30, Math.min(30, v.deltaY)) / 100); kadr = { x: w.x + x / w.k - x / k, y: w.y + y / w.k - y / k, k }; rysujMape(); }, { passive: false });
// GitHub trzyma starą stronę w pamięci przeglądarki 10 minut, a otwarta karta nie odświeża się sama; app.js?v=… zmienia się przy każdej publikacji
const nowaWersja = async () => { const h = await fetch(location.pathname, { cache: 'reload' }).then(r => r.text()).catch(() => ''), w = /src="(app\.js[^"]*)"/.exec(h)?.[1]; if (w && w !== $('script[src^="app.js"]').getAttribute('src') && !zajete()) powiedz('Jest nowa wersja strony.', 'Odśwież', 'swieza'); };
document.addEventListener('visibilitychange', () => document.hidden || odswiez().then(nowaWersja));
setInterval(() => document.hidden || wToku || odswiez(), 5000);
if (SB_URL) odswiez(true).then(nowaWersja); else app.innerHTML = '<div class="wej"><h1>Drzewo rodziny</h1><p style="margin-top:12px">Strona jest w przygotowaniu.</p></div>';
