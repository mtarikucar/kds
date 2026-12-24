import adana from '../assets/food/adana.webp';
import ayran from '../assets/food/ayran.webp';
import baklava from '../assets/food/baklava.webp';
import borek from '../assets/food/borek.webp';
import humus from '../assets/food/humus.webp';
import kahve from '../assets/food/kahve.webp';
import karisik from '../assets/food/karisik.webp';
import kasarli from '../assets/food/kasarli.webp';
import kiymali from '../assets/food/kiymali.webp';
import kofte from '../assets/food/kofte.webp';
import kunefe from '../assets/food/kunefe.webp';
import mercimek from '../assets/food/mercimek.webp';
import salgam from '../assets/food/salgam.webp';
import tavuk from '../assets/food/tavuk.webp';

/** "Şiş", "SIS" and "şiş" are the same dish on every keyboard. */
const fold = (text: string) =>
  text
    .replace(/[Iİı]/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Served in bread or raw: the plate in the picture would be another dish. */
const OTHERWISE = /\b(durum|ekmek|sandvic|burger|pizza|salata|cig|icli|vegan)/;

// The first match wins, so the closer name stands before the looser one.
const PICTURES: [RegExp, string][] = [
  [/(mercimek|ezogelin|domates|tarhana).*corba|lentil soup/, mercimek],
  [/corba|soup/, ''],
  [/\bhum+us\b/, humus],
  [/(sigara|pacanga|kalem).*bore/, borek],
  [/kasar.*pide|pide.*kasar/, kasarli],
  [/(kiyma|karisik|kusbasi).*pide|pide.*(kiyma|kusbasi)/, kiymali],
  [/pide|mercimek/, ''],
  [/\b(adana|urfa)\b/, adana],
  [/karisik izgara|izgara karisik|mixed grill/, karisik],
  [/(tavuk|pilic|chicken).*(\bsis\b|izgara|kebap|kebab|shish)/, tavuk],
  [/kofte|meatball/, kofte],
  [/baklava/, baklava],
  [/kunefe/, kunefe],
  [/\bayran\b/, ayran],
  [/turk kahvesi|turkish coffee/, kahve],
  [/salgam/, salgam],
];

/**
 * A drawn picture of a dish that has no photo, for the staff's own screens.
 * Nothing at all rather than the wrong dish. The guest never sees these: what
 * the guest sees must be the restaurant's own food.
 */
export function foodPicture(name: string): string | null {
  const dish = fold(name);
  if (OTHERWISE.test(dish)) return null;
  return PICTURES.find(([pattern]) => pattern.test(dish))?.[1] || null;
}
