/** ¿El resultado está fuera de los límites de especificación? (límites inclusivos). */
export function outOfSpec(value: number, lower: number | null, upper: number | null) {
  return (lower !== null && value < lower) || (upper !== null && value > upper);
}
