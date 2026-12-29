export { uploadPluginArchive } from '@/features/plugins';

export const isPluginArchiveName = (fileName: string) =>
  /\.(tar|tar\.gz|tgz)$/i.test(fileName);
