// Calls tick(dt, elapsed) once per animation frame, in seconds, but only while `el` is on screen:
// a hero that has been scrolled away costs nothing. Returns a function that stops it.
export default function whileVisible(el, tick) {
  let frame = 0, last = 0, elapsed = 0, visible = true

  const run = (time) => {
    if (!visible) { frame = 0; return }
    frame = requestAnimationFrame(run)
    const dt = last ? Math.min((time - last) / 1000, 0.1) : 0
    last = time
    elapsed += dt
    tick(dt, elapsed)
  }

  const watching = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible && !frame) { last = 0; frame = requestAnimationFrame(run) }
  })
  watching.observe(el)
  frame = requestAnimationFrame(run)

  return () => { cancelAnimationFrame(frame); watching.disconnect() }
}
