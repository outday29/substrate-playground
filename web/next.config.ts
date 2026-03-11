import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@polkadot/api", "@polkadot/util-crypto", "@polkadot/keyring", "@polkadot/util", "@polkadot/types"],
};

export default nextConfig;
