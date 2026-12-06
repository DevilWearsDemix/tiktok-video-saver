const $ = id => document.getElementById(id);
let lastNewest;
function play(entry) { $('player').src = entry.media; $('player').play().catch(() => {}); $('playing').textContent = entry.title; }
function el(tag, text, cls) { const node = document.createElement(tag); if (text) node.textContent = text; if (cls) node.className = cls; return node; }
function render(state) {
  $('folder').textContent = state.folder;
  $('choose').disabled = state.queue.some(q => q.status === 'loading' || q.status === 'waiting');
  $('queue').replaceChildren(...state.queue.map(q => el('div', q.url + '\n' + q.message, q.status)));
  $('items').replaceChildren();
  if (!state.history.length) $('items').append(el('p', 'Здесь появятся скачанные видео.'));
  for (const entry of state.history) {
    const row = el('div', '', 'history-item');
    const cover = entry.cover ? el('img', '', 'cover') : el('div', '▶', 'cover');
    if (entry.cover) { cover.src = entry.cover; cover.alt = 'Обложка видео'; }
    const detail = el('div', '', 'detail');
    const source = el('input', '', 'source'); source.readOnly = true; source.value = entry.url; source.title = 'Ссылка на оригинал — можно скопировать';
    const actions = el('div', '', 'actions');
    const watch = el('button', 'Смотреть'); watch.disabled = !entry.exists; watch.onclick = () => play(entry);
    const reveal = el('button', 'Показать в проводнике', 'secondary'); reveal.disabled = !entry.exists; reveal.onclick = async () => { await window.desktop.reveal(entry.id); render(await window.desktop.state()); };
    const remove = el('button', 'Удалить из истории', 'secondary');
    remove.title = 'Видео останется на диске';
    remove.onclick = async () => {
      try { await window.desktop.removeHistory(entry.id); }
      catch (error) { $('notice').textContent = error.message; }
    };
    actions.append(watch, reveal, remove);
    detail.append(el('strong', entry.title), source, el('p', new Date(entry.date).toLocaleString('ru-RU')), el('p', entry.file), el('p', entry.exists ? 'Файл на месте' : 'Файла нет по сохранённому пути: удалён или перемещён', entry.exists ? '' : 'missing'), actions);
    row.append(cover, detail); $('items').append(row);
  }
  const newest = state.history[0];
  if (newest && newest.id !== lastNewest) { if (newest.exists) play(newest); lastNewest = newest.id; }
}
$('form').onsubmit = async event => {
  event.preventDefault();
  try { await window.desktop.enqueue($('urls').value); $('notice').textContent = 'Добавлено в очередь. Можно добавлять следующие ссылки.'; }
  catch (error) { $('notice').textContent = error.message; }
};
$('choose').onclick = () => window.desktop.folder();
$('refresh').onclick = async () => render(await window.desktop.state());
window.desktop.subscribe(render);
window.desktop.state().then(render);
