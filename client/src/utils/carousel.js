/** Which page a horizontally scrolled track is on, and how many it has. */
export function carouselPages({ scrollLeft, clientWidth, scrollWidth }, gap = 0) {
  // browsers report fractions of a pixel when zoomed
  const slack = 2;
  if (!clientWidth || scrollWidth - clientWidth <= slack) return { count: 1, page: 0, atStart: true, atEnd: true };
  const step = clientWidth + gap;
  const count = Math.ceil((scrollWidth + gap - slack) / step);
  const atStart = scrollLeft <= slack;
  const atEnd = scrollLeft >= scrollWidth - clientWidth - slack;
  // the last page is usually shorter than a full step
  const page = atEnd ? count - 1 : Math.min(count - 1, Math.round(scrollLeft / step));
  return { count, page, atStart, atEnd };
}
