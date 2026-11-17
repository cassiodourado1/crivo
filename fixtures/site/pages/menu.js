const botao = document.getElementById('abrir-menu');
const menu = document.getElementById('menu-principal');
botao.addEventListener('click', () => {
  const aberto = botao.getAttribute('aria-expanded') === 'true';
  botao.setAttribute('aria-expanded', String(!aberto));
  menu.hidden = aberto;
});
