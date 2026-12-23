declare module "*.graphqls" {
  const sdl: string;
  export default sdl;
}
declare module "*.graphql" {
  const content: string;
  export default content;
}
