// aside — apply saved theme before CSS loads (prevents flash of wrong theme)
if (localStorage.getItem('asideTheme') === 'dark') {
  document.documentElement.classList.add('dark');
}
