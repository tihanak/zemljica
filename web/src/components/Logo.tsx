import { brand } from '../brand';

const src = (name: string) => `${import.meta.env.BASE_URL}logo/${name}.svg`;

/** Znak (šapa od pet uskih čestica), natpis i slogan. Ime čita element koji ga okružuje. */
export function Logo() {
  return (
    <>
      <img className="logo-mark" src={src('znak')} alt="" width={46} height={50} />
      <span className="logo-text">
        <span className="logo-name"><img src={src('natpis')} alt="" width={338} height={92} /><small>{brand.byline}</small></span>
        <img className="logo-slogan" src={src('slogan')} alt="" width={935} height={115} />
      </span>
    </>
  );
}
