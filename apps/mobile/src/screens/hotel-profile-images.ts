import { File as LocalFile, FileMode } from "expo-file-system";
import { launchImageLibraryAsync, UIImagePickerPreferredAssetRepresentationMode, type ImagePickerAsset } from "expo-image-picker";
import { Platform } from "react-native";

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

  const images: ProfileImage[] = [];
  let skipped = 0;
  let overLimit = false;
  try {
    for (const asset of result.assets) {
      if (images.length === limit) {
        overLimit = true;
        break;
      }
      const image = await prepareImage(asset);
      if (image) images.push(image);
      else skipped++;
    }
  } finally {
    if (Platform.OS === "web") {
      for (const asset of result.assets) URL.revokeObjectURL(asset.uri);
    }
  }
  return { images, skipped, overLimit };
}

async function prepareImage(asset: ImagePickerAsset): Promise<ProfileImage | null> {
  if (Platform.OS === "web") {
    const file = asset.file;
    if (!file || file.size === 0 || file.size > MAX_IMAGE_BYTES || !asset.width || !asset.height) return null;
    const mimeType = imageMimeType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
    if (!mimeType) return null;
    const dataUrl = await readDataUrl(file.slice(0, file.size, mimeType));
    const base64Start = dataUrl.indexOf(",") + 1;
    return {
      id: asset.uri,
      uri: dataUrl,
      readUpload: async () => ({ base64: dataUrl.slice(base64Start), mimeType }),
    };
  }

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
