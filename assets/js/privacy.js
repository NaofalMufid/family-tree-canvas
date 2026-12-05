// Pengalih bahasa ringan untuk halaman Kebijakan Privasi.
(function () {
  var buttons = document.querySelectorAll('[data-set-lang]');
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener('click', function () {
      var mode = this.getAttribute('data-set-lang');
      document.body.classList.remove('mode-id', 'mode-en');
      if (mode === 'id') document.body.classList.add('mode-id');
      if (mode === 'en') document.body.classList.add('mode-en');

      for (var j = 0; j < buttons.length; j++) {
        buttons[j].classList.remove('active');
      }
      this.classList.add('active');
    });
  }
})();
