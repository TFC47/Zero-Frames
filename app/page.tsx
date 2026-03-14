"use client";

import React, { useState, useCallback, useEffect, useRef } from "react";
import { useDropzone } from "react-dropzone";
import { UploadCloud, FileVideo, Loader2, Download, Play, Scissors, Image as ImageIcon } from "lucide-react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import ReactCrop, { type Crop, type PixelCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';

export default function ZeroFrames() {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const [isLoaded, setIsLoaded] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  
  // Crop States
  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  
  // Use 'any' here so TS doesn't yell about mixing Image and Video elements
  const mediaRef = useRef<any>(null); 
  const ffmpegRef = useRef<any>(null);

  useEffect(() => {
    const loadFFmpeg = async () => {
      ffmpegRef.current = new FFmpeg();
      const ffmpeg = ffmpegRef.current;
      const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
      
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      setIsLoaded(true);
    };
    loadFFmpeg();
  }, []);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles && acceptedFiles.length > 0) {
      const file = acceptedFiles[0];
      setVideoFile(file);
      setVideoUrl(URL.createObjectURL(file));
      setGifUrl(null);
      setCrop(undefined);
    }
  }, []);

  // Now accepting GIFs too!
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "video/*": [".mp4", ".mov", ".webm"], "image/gif": [".gif"] },
    maxFiles: 1,
  });

const convertToGif = async () => {
    if (!videoFile || !mediaRef.current) return;
    setIsProcessing(true);
    
    const ffmpeg = ffmpegRef.current;
    
    // Dynamically grab the file extension (mp4, gif, etc.)
    const fileExt = videoFile.name.split('.').pop() || 'mp4';
    const inputName = `input.${fileExt}`;
    
    await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

    let filterString = 'fps=10,scale=500:-1:flags=lanczos';

    if (completedCrop && completedCrop.width > 0 && completedCrop.height > 0) {
      const sourceWidth = mediaRef.current.videoWidth || mediaRef.current.naturalWidth;
      const sourceHeight = mediaRef.current.videoHeight || mediaRef.current.naturalHeight;
      
      const scaleX = sourceWidth / mediaRef.current.offsetWidth;
      const scaleY = sourceHeight / mediaRef.current.offsetHeight;
      
      const cropX = Math.round(completedCrop.x * scaleX);
      const cropY = Math.round(completedCrop.y * scaleY);
      const cropW = Math.round(completedCrop.width * scaleX);
      const cropH = Math.round(completedCrop.height * scaleY);

      filterString = `crop=${cropW}:${cropH}:${cropX}:${cropY},${filterString}`;
    }
    
    await ffmpeg.exec(['-i', inputName, '-vf', filterString, '-c:v', 'gif', 'output.gif']);
    const data = await ffmpeg.readFile('output.gif');
    
    // THE FIX: We cast to 'any' here to bypass the SharedArrayBuffer strictness on Vercel
    const url = URL.createObjectURL(new Blob([data as any], { type: 'image/gif' }));
    
    setGifUrl(url);
    setIsProcessing(false);
  };
  
  // Calculate live real pixel dimensions for the UI
  let realW = 0, realH = 0, realX = 0, realY = 0;
  if (completedCrop && mediaRef.current) {
    const sourceWidth = mediaRef.current.videoWidth || mediaRef.current.naturalWidth;
    const sourceHeight = mediaRef.current.videoHeight || mediaRef.current.naturalHeight;
    if (sourceWidth && mediaRef.current.offsetWidth) {
      const scaleX = sourceWidth / mediaRef.current.offsetWidth;
      const scaleY = sourceHeight / mediaRef.current.offsetHeight;
      realX = Math.round(completedCrop.x * scaleX);
      realY = Math.round(completedCrop.y * scaleY);
      realW = Math.round(completedCrop.width * scaleX);
      realH = Math.round(completedCrop.height * scaleY);
    }
  }

  const isGif = videoFile?.type === 'image/gif';

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-50 flex flex-col items-center py-12 px-4 font-sans">
      <header className="mb-8 text-center space-y-2">
        <h1 className="text-4xl font-bold tracking-tight bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
          Zero-Frames
        </h1>
        <p className="text-neutral-400 max-w-md mx-auto text-sm">
          Lightning-fast, client-side video and GIF cropper.
        </p>
      </header>

      <div className="w-full max-w-4xl bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-2xl">
        {!isLoaded ? (
          <div className="py-20 flex flex-col items-center justify-center space-y-4">
            <Loader2 className="w-10 h-10 text-emerald-400 animate-spin" />
            <p className="text-neutral-400 font-medium">Revving up the Engine...</p>
          </div>
        ) : !videoFile ? (
          <div
            {...getRootProps()}
            className={`border-2 border-dashed rounded-xl p-16 flex flex-col items-center justify-center transition-all cursor-pointer ${
              isDragActive ? "border-emerald-500 bg-emerald-500/10" : "border-neutral-700 hover:border-neutral-500 hover:bg-neutral-800/50"
            }`}
          >
            <input {...getInputProps()} />
            <UploadCloud className={`w-16 h-16 mb-4 ${isDragActive ? "text-emerald-400" : "text-neutral-500"}`} />
            <h3 className="text-xl font-semibold mb-2">Drop your video or GIF here</h3>
          </div>
        ) : (
          <div className="flex flex-col items-center space-y-6">
            
            {gifUrl ? (
              <div className="space-y-4 flex flex-col items-center py-8">
                <img src={gifUrl} alt="Converted GIF" className="max-w-full h-auto rounded-lg border border-neutral-700 shadow-lg" />
                <div className="flex gap-4 mt-4">
                  <button onClick={() => setGifUrl(null)} className="px-6 py-3 rounded-lg font-medium bg-neutral-800 text-white hover:bg-neutral-700 transition-colors">
                    Crop Again
                  </button>
                  <a href={gifUrl} download={`${videoFile.name.split('.')[0]}_zeroframes.gif`} className="px-6 py-3 rounded-lg font-medium bg-emerald-600 text-white hover:bg-emerald-500 transition-colors flex items-center gap-2">
                    <Download className="w-5 h-5" /> Download Final GIF
                  </a>
                </div>
              </div>
            ) : (
              <div className="w-full flex flex-col items-center space-y-4">
                
                {/* Live Dimension Display */}
                <div className="w-full bg-neutral-950 border border-neutral-800 rounded-lg p-3 flex justify-between items-center font-mono text-sm shadow-inner">
                   <div className="text-neutral-400">
                     <span className="text-blue-400 mr-2">X: {realX}px</span>
                     <span className="text-blue-400">Y: {realY}px</span>
                   </div>
                   <div className="text-emerald-400 font-bold tracking-wide">
                     {realW}px <span className="text-neutral-600">x</span> {realH}px
                   </div>
                </div>

                <div className="w-full bg-black rounded-lg overflow-hidden border border-neutral-800 flex justify-center items-center p-2">
                  <ReactCrop
                    crop={crop}
                    onChange={(_, percentCrop) => setCrop(percentCrop)}
                    onComplete={(c) => setCompletedCrop(c)}
                    className="max-h-[50vh]"
                  >
                    {isGif ? (
                       <img
                         ref={mediaRef}
                         src={videoUrl}
                         alt="Upload preview"
                         className="max-w-full max-h-[50vh]"
                         onLoad={() => setCrop({ unit: '%', width: 50, height: 50, x: 25, y: 25 })}
                       />
                    ) : (
                       <video
                         ref={mediaRef}
                         src={videoUrl}
                         controls
                         autoPlay
                         loop
                         muted
                         className="max-w-full max-h-[50vh]"
                         onLoadedMetadata={() => setCrop({ unit: '%', width: 50, height: 50, x: 25, y: 25 })}
                       />
                    )}
                  </ReactCrop>
                </div>
                
                <p className="text-neutral-400 text-sm flex items-center gap-2">
                  <Scissors className="w-4 h-4"/> Drag the handles to crop exactly what you need.
                </p>

                <div className="flex gap-4 pt-4 border-t border-neutral-800 w-full justify-center">
                  <button 
                    onClick={() => { setVideoFile(null); setVideoUrl(""); }}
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
                    {isProcessing ? <><Loader2 className="w-4 h-4 animate-spin" /> Processing Cropped GIF...</> : <><Play className="w-4 h-4" /> Convert to GIF</>}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
