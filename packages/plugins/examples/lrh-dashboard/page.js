// What the page needs a script of its own for: to read the file that is picked. This runs in the page, not in the worker: it has the
// page's DOM and nothing of the app. index.js draws everything, and works without this too: where a page has no script (the browser
// and Android builds) a PPS export is pasted instead.
document.documentElement.classList.add('scripted')

document.addEventListener('change', async (e) => {
  const file = e.target.id === 'file' && e.target.files[0]
  if (!file) return
  try {
    plugin.send({ name: file.name, text: await file.text() })
  } catch (error) {
    plugin.send({ name: file.name, error: String(error?.message ?? error) })
  }
  // the same file can be picked again
  e.target.value = ''
})

// the page is in sight: one that isn't is not heard, and needs nothing worked out for it
const here = () => plugin.send({ here: true })
here()
setInterval(here, 1000)
