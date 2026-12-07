import { File as LocalFile, FileMode } from "expo-file-system";
import { launchImageLibraryAsync, UIImagePickerPreferredAssetRepresentationMode, type ImagePickerAsset } from "expo-image-picker";

const MAX_IMAGE_BYTES = 5 * 1_024 * 1_024;

type ImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export type ProfileImage = {
  id: string;
  uri: string;
  readUpload?: () => Promise<{ base64: string; mimeType: ImageMimeType }>;
};

export async function pickProfileImages(multiple: boolean, limit: number) {
  const result = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: multiple,
    orderedSelection: multiple,
    selectionLimit: limit,
    preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (result.canceled) return null;
  return prepareImages(result.assets, limit, prepareNativeImage);
}

export function readProfileImageFiles(files: File[], limit: number) {
  return prepareImages(files, limit, prepareWebImage);
}

async function prepareImages<T>(items: T[], limit: number, prepareImage: (item: T) => Promise<ProfileImage | null>) {
  const images: ProfileImage[] = [];
  let skipped = 0;
  for (const item of items) {
    if (images.length === limit) return { images, skipped, overLimit: true };
    const image = await prepareImage(item);
    if (image) images.push(image);
    else skipped++;
  }
  return { images, skipped, overLimit: false };
}

async function prepareWebImage(file: File): Promise<ProfileImage | null> {
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) return null;
  const mimeType = imageMimeType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!mimeType) return null;

  const imageFile = file.slice(0, file.size, mimeType);
  const objectUrl = URL.createObjectURL(imageFile);
  try {
    const preview = new Image();
    preview.src = objectUrl;
    const canDecode = await preview.decode().then(() => true, () => false);
    if (!canDecode) return null;

    const dataUrl = await readDataUrl(imageFile);
    const base64Start = dataUrl.indexOf(",") + 1;
    return {
      id: objectUrl,
      uri: dataUrl,
      readUpload: async () => ({ base64: dataUrl.slice(base64Start), mimeType }),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function prepareNativeImage(asset: ImagePickerAsset): Promise<ProfileImage | null> {
  const file = new LocalFile(asset.uri);
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) return null;
  // The picker can convert a file, so use the cached bytes to identify its format.
  const handle = file.open(FileMode.ReadOnly);
  try {
    const mimeType = imageMimeType(await handle.readBytes(12));
    if (!mimeType) return null;
    return { id: asset.uri, uri: asset.uri, readUpload: async () => ({ base64: await file.base64(), mimeType }) };
  } finally {
    handle.close();
  }
}

function imageMimeType(header: Uint8Array): ImageMimeType | null {
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return "image/jpeg";
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => header[index] === byte)) return "image/png";
  if (String.fromCharCode(...header.slice(0, 4)) === "RIFF" && String.fromCharCode(...header.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

function readDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
