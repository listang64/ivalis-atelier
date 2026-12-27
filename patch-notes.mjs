const dateFormat = new Intl.DateTimeFormat('fr-FR', {dateStyle:'long', timeZone:'UTC'});
const escapeText = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const hasText = text => typeof text === 'string' && text.trim().length > 0;

export function renderPatchNotes(notes) {
  const versions = new Set();
  return [...notes].sort((a,b) => b.version - a.version).map(({version,date,title,changes}, index) => {
    if (!Number.isSafeInteger(version) || version < 572 || versions.has(version))
      throw Error('Version invalide ou en double : ' + version);
    versions.add(version);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10) !== date || !hasText(title) ||
        !Array.isArray(changes) || !changes.length || !changes.every(hasText))
      throw Error('Note incomplète pour la v' + version);
    return `<article class="patch-entry" aria-labelledby="patch-${version}">
      <div class="patch-meta"><strong>v${version}</strong><time datetime="${date}">${dateFormat.format(new Date(date))}</time></div>
      <div class="patch-body">
        ${index === 0 ? '<span class="journal-badge">Dernière version</span>' : ''}
        <h2 id="patch-${version}">${escapeText(title)}</h2>
        <ul>${changes.map(change => '<li>' + escapeText(change) + '</li>').join('')}</ul>
      </div>
    </article>`;
  }).join('\n');
}
