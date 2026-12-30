// Files imported as plain text (see the `loader` option in scripts/build.mjs).
declare module '*.css' {
  const content: string;
  export default content;
}
declare module '*.html' {
  const content: string;
  export default content;
}

// The canvas viewer as one minified script (see the `viewer-bundle` plugin in scripts/build.mjs).
declare module 'viewer:bundle' {
  const content: string;
  export default content;
}
