/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    // pdfjs-dist tries to resolve a node canvas module in some paths; not needed in browser.
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
