/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The eval runner reads eval/eval_set.csv at runtime, so make sure Vercel ships it with those routes.
  outputFileTracingIncludes: {
    '/api/evals/*': ['./eval/eval_set.csv'],
    '/evals/run': ['./eval/eval_set.csv'],
  },
};

export default nextConfig;
