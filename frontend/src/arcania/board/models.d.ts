// The board kit's files, as the addresses the bundler gives them.
declare module "*.glb" {
  const url: string;
  export default url;
}
declare module "*.webp" {
  const url: string;
  export default url;
}
