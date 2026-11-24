"use client";

import React, { useState, useCallback, useEffect, useRef } from "react";
import { useDropzone } from "react-dropzone";
import { UploadCloud, Loader2, Download, Play, Scissors } from "lucide-react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import ReactCrop, { type Crop, type PixelCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";

export function GifStudioModule() {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const [isLoaded, setIsLoaded] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [gifUrl, setGifUrl] = useState<string | null>(null);

  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  const [realCoords, setRealCoords] = useState({ x: 0, y: 0, w: 0, h: 0 });

  const mediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const ffmpegRef = useRef<FFmpeg | null>(null);

  useEffect(() => {
    const loadFFmpeg = async () => {
      const ffmpeg = new FFmpeg();
      ffmpegRef.current = ffmpeg;
      const baseURL = "/vendor/ffmpeg";
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
      });
      setIsLoaded(true);
    };
    loadFFmpeg().catch(() => {
      setIsLoaded(true);
    });
  }, []);

  const updateRealCoords = useCallback((c?: PixelCrop) => {
    const el = mediaRef.current;
    if (!c || !el) {
      setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
      return;
    }
    const sourceWidth =
      el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const sourceHeight =
      el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    if (sourceWidth && el.offsetWidth) {
      const scaleX = sourceWidth / el.offsetWidth;
      const scaleY = sourceHeight / el.offsetHeight;
      setRealCoords({
        x: Math.round(c.x * scaleX),
        y: Math.round(c.y * scaleY),
        w: Math.round(c.width * scaleX),
        h: Math.round(c.height * scaleY),
      });
    }
  }, []);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles && acceptedFiles.length > 0) {
      const file = acceptedFiles[0];
      setVideoFile(file);
      setVideoUrl(URL.createObjectURL(file));
      setGifUrl(null);
      setCrop(undefined);
      setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "video/*": [".mp4", ".mov", ".webm"], "image/gif": [".gif"] },
    maxFiles: 1,
  });

  const convertToGif = async () => {
    if (!videoFile || !mediaRef.current || !ffmpegRef.current) return;
    setIsProcessing(true);

    const ffmpeg = ffmpegRef.current;
    const fileExt = videoFile.name.split(".").pop() || "mp4";
    const inputName = `input.${fileExt}`;

    await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

    let filterString = "fps=10,scale=500:-1:flags=lanczos";

    if (completedCrop && completedCrop.width > 0 && completedCrop.height > 0) {
      const el = mediaRef.current;
      const sourceWidth =
        el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
      const sourceHeight =
        el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;

      const scaleX = sourceWidth / el.offsetWidth;
      const scaleY = sourceHeight / el.offsetHeight;

      const cropX = Math.round(completedCrop.x * scaleX);
      const cropY = Math.round(completedCrop.y * scaleY);
      const cropW = Math.round(completedCrop.width * scaleX);
      const cropH = Math.round(completedCrop.height * scaleY);

      filterString = `crop=${cropW}:${cropH}:${cropX}:${cropY},${filterString}`;
    }

    await ffmpeg.exec(["-i", inputName, "-vf", filterString, "-c:v", "gif", "output.gif"]);
    const data = await ffmpeg.readFile("output.gif");
    const bytes =
      data instanceof Uint8Array
        ? new Uint8Array(data)
        : new TextEncoder().encode(data);
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/gif" }));

    setGifUrl(url);
    setIsProcessing(false);
  };

  const isGif = videoFile?.type === "image/gif";

  return (
    <div className="w-full bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-2xl">
      {!isLoaded ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-4">
          <Loader2 className="w-10 h-10 text-emerald-400 animate-spin" />
          <p className="text-neutral-400 font-medium">Revving up the Engine...</p>
        </div>
      ) : !videoFile ? (
        <div
          {...getRootProps()}
          className={`border-2 border-dashed rounded-xl p-16 flex flex-col items-center justify-center transition-all cursor-pointer ${
            isDragActive
              ? "border-emerald-500 bg-emerald-500/10"
              : "border-neutral-700 hover:border-neutral-500 hover:bg-neutral-800/50"
          }`}
        >
          <input {...getInputProps()} />
          <UploadCloud
            className={`w-16 h-16 mb-4 ${isDragActive ? "text-emerald-400" : "text-neutral-500"}`}
          />
          <h3 className="text-xl font-semibold mb-2">Drop your video or GIF here</h3>
        </div>
      ) : (
        <div className="flex flex-col items-center space-y-6">
          {gifUrl ? (
            <div className="space-y-4 flex flex-col items-center py-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={gifUrl}
                alt="Converted GIF"
                className="max-w-full h-auto rounded-lg border border-neutral-700 shadow-lg"
              />
              <div className="flex gap-4 mt-4">
                <button
                  onClick={() => setGifUrl(null)}
                  className="px-6 py-3 rounded-lg font-medium bg-neutral-800 text-white hover:bg-neutral-700 transition-colors"
                >
                  Crop Again
                </button>
                <a
                  href={gifUrl}
                  download={`${videoFile.name.split(".")[0]}_zeroframes.gif`}
                  className="px-6 py-3 rounded-lg font-medium bg-emerald-600 text-white hover:bg-emerald-500 transition-colors flex items-center gap-2"
                >
                  <Download className="w-5 h-5" /> Download Final GIF
                </a>
              </div>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center space-y-4">
              <div className="w-full bg-neutral-950 border border-neutral-800 rounded-lg p-3 flex justify-between items-center font-mono text-sm shadow-inner">
                <div className="text-neutral-400">
                  <span className="text-blue-400 mr-2">X: {realCoords.x}px</span>
                  <span className="text-blue-400">Y: {realCoords.y}px</span>
                </div>
                <div className="text-emerald-400 font-bold tracking-wide">
                  {realCoords.w}px <span className="text-neutral-600">x</span>{" "}
                  {realCoords.h}px
                </div>
              </div>

              <div className="w-full bg-black rounded-lg overflow-hidden border border-neutral-800 flex justify-center items-center p-2">
                <ReactCrop
                  crop={crop}
                  onChange={(_, percentCrop) => setCrop(percentCrop)}
                  onComplete={(c) => {
                    setCompletedCrop(c);
                    updateRealCoords(c);
                  }}
                  className="max-h-[50vh]"
                >
                  {isGif ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      ref={mediaRef as React.RefObject<HTMLImageElement>}
                      src={videoUrl}
                      alt="Upload preview"
                      className="max-w-full max-h-[50vh]"
                      onLoad={() =>
                        setCrop({ unit: "%", width: 50, height: 50, x: 25, y: 25 })
                      }
                    />
                  ) : (
                    <video
                      ref={mediaRef as React.RefObject<HTMLVideoElement>}
                      src={videoUrl}
                      controls
                      autoPlay
                      loop
                      muted
                      className="max-w-full max-h-[50vh]"
                      onLoadedMetadata={() =>
                        setCrop({ unit: "%", width: 50, height: 50, x: 25, y: 25 })
                      }
                    />
                  )}
                </ReactCrop>
              </div>

              <p className="text-neutral-400 text-sm flex items-center gap-2">
                <Scissors className="w-4 h-4" /> Drag the handles to crop exactly what you
                need.
              </p>

              <div className="flex gap-4 pt-4 border-t border-neutral-800 w-full justify-center">
                <button
                  onClick={() => {
                    setVideoFile(null);
                    setVideoUrl("");
                  }}
                  disabled={isProcessing}
                  className="px-6 py-2 rounded-lg font-medium text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={convertToGif}
                  disabled={isProcessing}
                  className="px-8 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-500 transition-colors flex items-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Processing Cropped GIF...
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" /> Convert to GIF
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
