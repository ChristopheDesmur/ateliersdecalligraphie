import type { APIRoute, GetStaticPaths } from "astro";
import sharp from "sharp";
import { getAllArtworks } from "@/data/artworks";
import { VARIANTS, needsVariant, type Variant } from "@/data/artwork-images";

export const prerender = true;

export const getStaticPaths: GetStaticPaths = () =>
  getAllArtworks().flatMap((artwork) =>
    (Object.keys(VARIANTS) as Variant[])
      .filter((variant) => needsVariant(artwork, variant))
      .map((variant) => ({
        params: { file: `${artwork.slug}-${variant}` },
        props: { src: artwork.src, variant },
      }))
  );

export const GET: APIRoute = async ({ props }) => {
  const { max, quality } = VARIANTS[props.variant as Variant];
  const image = await sharp(`./public${props.src}`)
    .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
    .webp({ quality })
    .toBuffer();
  return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/webp" } });
};
