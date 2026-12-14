import { MetallicOruBrand, computeFacetHighlights } from "./etudex-oru-brand.tsx";

export { computeFacetHighlights };

function SantaHat({ id }: { id: string }) {
  return (
    <g className="winter-oru-hat">
      <polygon id={`${id}-cap`} points="226,342 286,260 326,276 365,344 314,317 296,371" fill="#9a3342" />
      <polygon points="226,342 286,260 326,276" fill="#b74857" />
      <polygon points="326,276 314,317 296,371 268,355" fill="#772130" />
      <polygon points="326,276 365,344 314,317" fill="#a63c4b" />
      <polyline points="226,342 286,260 326,276 365,344" stroke="#f6dce0" strokeOpacity=".5" strokeWidth="2.8" />

      <polygon id={`${id}-brim`} points="211,364 218,338 228,331 303,360 311,371 300,397 288,395 221,367" fill="#89a7be" stroke="#89a7be" strokeWidth="2.6" />
      <polygon points="211,364 218,338 228,331 303,360 290,389 221,363" fill="var(--oru-snow)" />
      <polygon points="303,360 311,371 300,397 290,389" fill="#c7dceb" />

      <polygon id={`${id}-pom`} points="342,349 350,334 369,328 385,338 390,355 379,372 359,376 344,365" fill="#89a7be" stroke="#89a7be" strokeWidth="2.6" />
      <polygon points="342,349 350,334 369,328 385,338 370,356 344,365" fill="var(--oru-snow)" />
      <polygon points="370,356 385,338 390,355 379,372" fill="#bdd5e7" />
      <polygon points="350,334 369,328 358,348" fill="#f7fbff" />
    </g>
  );
}

export function WinterOruBrand({ title }: { title: string }) {
  return (
    <MetallicOruBrand
      title={title}
      className="winter-oru"
      renderHat={(id) => (
        <>
          <SantaHat id={id} />
          <g className="oru-metallic-light" clipPath={`url(#${id}-hat)`}>
            <rect width="936" height="814" fill={`url(#${id}-spot)`} opacity=".28" />
            <rect width="936" height="814" fill={`url(#${id}-prism)`} opacity=".55" />
          </g>
        </>
      )}
    />
  );
}
