interface PixelArtProps {
  /** Una cadena por fila; `#` es un píxel encendido. */
  rows: readonly string[];
  /** Lado de cada píxel, en px. */
  size?: number;
  label?: string;
  className?: string;
}

/** Dibujo de píxeles del color del texto. Sin `label`, es decorativo. */
export function PixelArt({ rows, size = 2, label, className }: PixelArtProps) {
  const width = Math.max(...rows.map((row) => row.length));
  const path = rows
    .flatMap((row, y) => [...row].map((cell, x) => (cell === '#' ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <svg
      width={width * size}
      height={rows.length * size}
      viewBox={`0 0 ${width} ${rows.length}`}
      shapeRendering="crispEdges"
      fill="currentColor"
      className={className}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <path d={path} />
    </svg>
  );
}
