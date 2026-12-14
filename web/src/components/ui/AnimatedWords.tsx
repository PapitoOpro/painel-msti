/**
 * Title that comes in word by word (pure CSS, as on the site). Screen readers get the whole sentence;
 * with reduced motion nothing moves.
 */
export function AnimatedWords({ text, delay = 0.05, step = 0.07 }: { text: string; delay?: number; step?: number }) {
  const words = text.split(' ');
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, i) => (
          <span key={`${word}-${i}`}>
            <span className="word-in" style={{ animationDelay: `${delay + i * step}s` }}>
              {word}
            </span>
            {i < words.length - 1 ? ' ' : null}
          </span>
        ))}
      </span>
    </>
  );
}
