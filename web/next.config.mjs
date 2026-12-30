export default {
  output: "export",
  devIndicators: false,
  env: { NEXT_PUBLIC_PREVIEW: process.env.NEXT_PUBLIC_PREVIEW || "0" },
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
};
