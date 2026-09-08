for (const button of document.querySelectorAll('[data-address]')) {
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.dataset.address);
    button.textContent = 'COPIED';
    window.setTimeout(() => { button.textContent = 'COPY ADDRESS'; }, 1800);
  });
}
