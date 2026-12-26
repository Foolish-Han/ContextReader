// Follow the image selected by <picture>, including after a theme change.
for (const image of document.querySelectorAll('.gallery img')) {
  const link = image.closest('a');
  const sync = () => { link.href = image.currentSrc || image.src; };
  image.addEventListener('load', sync);
  sync();
}

// Native disclosures remain usable if this file never loads.
for (const group of document.querySelectorAll('.specimens')) {
  const list = document.createElement('div');
  list.role = 'tablist';
  list.setAttribute('aria-label', group.dataset.label);
  const panels = [];
  const tabs = Array.from(group.children, disclosure => {
    const [summary, panel] = disclosure.children;
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.role = 'tab';
    tab.id = `${panel.id}-tab`;
    tab.setAttribute('aria-controls', panel.id);
    tab.textContent = summary.textContent;
    if (summary.lang) tab.lang = summary.lang;
    if (summary.dir) tab.dir = summary.dir;
    panel.role = 'tabpanel';
    panel.tabIndex = 0;
    panel.setAttribute('aria-labelledby', tab.id);
    panels.push(panel);
    list.append(tab);
    return tab;
  });

  function select(index) {
    tabs.forEach((tab, i) => {
      const active = i === index;
      tab.tabIndex = active ? 0 : -1;
      tab.setAttribute('aria-selected', String(active));
      panels[i].hidden = !active;
    });
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey) return;
      let next;
      switch (event.key) {
        case 'ArrowLeft': next = (i + tabs.length - 1) % tabs.length; break;
        case 'ArrowRight': next = (i + 1) % tabs.length; break;
        case 'Home': next = 0; break;
        case 'End': next = tabs.length - 1; break;
        default: return;
      }
      event.preventDefault();
      select(next);
      tabs[next].focus();
    });
  });
  select(0);
  group.replaceChildren(list, ...panels);
}
