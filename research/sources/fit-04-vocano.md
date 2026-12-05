Source: https://github.com/B05901022/VOCANO
Title: GitHub - B05901022/VOCANO: VOCANO: A note transcription framework for singing voice in polyphonic music · GitHub
Fetched: 2026-12-05T22:06:56.391Z

[Skip to content](https://github.com/B05901022/VOCANO#start-of-content)

You signed in with another tab or window. [Reload](https://github.com/B05901022/VOCANO) to refresh your session.You signed out in another tab or window. [Reload](https://github.com/B05901022/VOCANO) to refresh your session.You switched accounts on another tab or window. [Reload](https://github.com/B05901022/VOCANO) to refresh your session.Dismiss alert

{{ message }}

main

[**1** Branch](https://github.com/B05901022/VOCANO/branches) [**0** Tags](https://github.com/B05901022/VOCANO/tags)

[Go to Branches page](https://github.com/B05901022/VOCANO/branches)[Go to Tags page](https://github.com/B05901022/VOCANO/tags)

Go to file

Code

Open more actions menu

## Latest commit

[![B05901022](https://avatars.githubusercontent.com/u/43320894?v=4&size=40)](https://github.com/B05901022)[B05901022](https://github.com/B05901022/VOCANO/commits?author=B05901022)

[fix dependency](https://github.com/B05901022/VOCANO/commit/669b3faa2e3df4aaba84844496c7cb370b6feb1d)

5 years agoAug 9, 2021

[669b3fa](https://github.com/B05901022/VOCANO/commit/669b3faa2e3df4aaba84844496c7cb370b6feb1d) · 5 years agoAug 9, 2021

## History

[10 Commits](https://github.com/B05901022/VOCANO/commits/main/)

Open commit details

[View commit history for this file.](https://github.com/B05901022/VOCANO/commits/main/) 10 Commits

## Folders and files

| Name | Name | Last commit message | Last commit date |
| --- | --- | --- | --- |
| [vocano](https://github.com/B05901022/VOCANO/tree/main/vocano "vocano") | [vocano](https://github.com/B05901022/VOCANO/tree/main/vocano "vocano") | [Add: README.md; Add: Automatically download model](https://github.com/B05901022/VOCANO/commit/dbc7b2b2874734adce385b50e1111e74901e4054 "Add: README.md; Add: Automatically download model") | 6 years agoOct 25, 2020 |
| [LICENSE](https://github.com/B05901022/VOCANO/blob/main/LICENSE "LICENSE") | [LICENSE](https://github.com/B05901022/VOCANO/blob/main/LICENSE "LICENSE") | [Create LICENSE](https://github.com/B05901022/VOCANO/commit/b652a5b4b2623a9e83921afd99fab9bd3cd9fa5b "Create LICENSE") | 5 years agoJul 31, 2021 |
| [README.md](https://github.com/B05901022/VOCANO/blob/main/README.md "README.md") | [README.md](https://github.com/B05901022/VOCANO/blob/main/README.md "README.md") | [fix dependency](https://github.com/B05901022/VOCANO/commit/669b3faa2e3df4aaba84844496c7cb370b6feb1d "fix dependency") | 5 years agoAug 9, 2021 |
| [VOCANO.ipynb](https://github.com/B05901022/VOCANO/blob/main/VOCANO.ipynb "VOCANO.ipynb") | [VOCANO.ipynb](https://github.com/B05901022/VOCANO/blob/main/VOCANO.ipynb "VOCANO.ipynb") | [fix dependency](https://github.com/B05901022/VOCANO/commit/669b3faa2e3df4aaba84844496c7cb370b6feb1d "fix dependency") | 5 years agoAug 9, 2021 |
| [requirements.txt](https://github.com/B05901022/VOCANO/blob/main/requirements.txt "requirements.txt") | [requirements.txt](https://github.com/B05901022/VOCANO/blob/main/requirements.txt "requirements.txt") | [fix dependency](https://github.com/B05901022/VOCANO/commit/669b3faa2e3df4aaba84844496c7cb370b6feb1d "fix dependency") | 5 years agoAug 9, 2021 |
| View all files |

## Repository files navigation

# VOCANO: A note transcription framework for singing voice in polyphonic music

[Permalink: VOCANO: A note transcription framework for singing voice in polyphonic music](https://github.com/B05901022/VOCANO#vocano-a-note-transcription-framework-for-singing-voice-in-polyphonic-music)

[![Open In Colab](https://camo.githubusercontent.com/bc9ece8f645afd1edbf69b3006353a59d93a267f24f566f7acf1460df39061bb/68747470733a2f2f636f6c61622e72657365617263682e676f6f676c652e636f6d2f6173736574732f636f6c61622d62616467652e737667)](https://colab.research.google.com/github/B05901022/VOCANO/blob/main/VOCANO.ipynb)

Inference code of our work **VOCANO: A note transcription framework for singing voice in polyphonic music**. For training details, please check [this repo](https://github.com/B05901022/Note-Segmentation-SSL). **This work is now also working as part of the [Omnizart](https://github.com/Music-and-Culture-Technology-Lab/omnizart) project, which is able to transcribe pitched instruments, vocal melody, chords, drum events, and beat.** Complete demo including the whole Omnizart transcription pipeline is available on the [Omnizart Website](https://music-and-culture-technology-lab.github.io/omnizart-doc/). Omnizart is powered by the research outcomes from [Music and Culture Technology (MCT) Lab](https://sites.google.com/view/mctl/home).

## Overview

[Permalink: Overview](https://github.com/B05901022/VOCANO#overview)

In this repository, we present a VOCAl NOte transcription tool, named VOCANO, which can help transcribing vocal into MIDI files. We decompose singing voice transcription(SVT) into two parts: pitch extraction and note segmentation. Our pitch extraction model is a pre-trained Patch-CNN, which was from [our previous work](https://arxiv.org/abs/1804.09202); our note segmentation is a PyramidNet-110 with ShakeDrop regularization, which is an improvement from [Hierarchical classification networks](http://archives.ismir.net/ismir2019/paper/000111.pdf) trained by semi-supervised learning. See our paper for more details.

## Demo

[Permalink: Demo](https://github.com/B05901022/VOCANO#demo)

Examples using CMedia dataset and ISMIR2014 dataset are shown [here](https://drive.google.com/drive/folders/1Ebao0fih7JtXHNZ1XCu6WHYQTVsl7c8J?usp=sharing).

## Requirements

[Permalink: Requirements](https://github.com/B05901022/VOCANO#requirements)

Our testing is performed under Python3 and CUDA10.1, under PyTorch framework. You can either use our `requirements.txt` or manually install packages needed. For faster inferencing under NVIDIA GTX/RTX devices, it is recommended to install [CuPy](https://github.com/cupy/cupy) and use `-use_cp` flag while running our code.

### Clone this repository

[Permalink: Clone this repository](https://github.com/B05901022/VOCANO#clone-this-repository)

```
$ git clone https://github.com/B05901022/VOCANO.git
$ cd VOCANO
```

### Install [NVIDIA-apex](https://github.com/NVIDIA/apex)

[Permalink: Install NVIDIA-apex](https://github.com/B05901022/VOCANO#install-nvidia-apex)

```
$ git clone https://github.com/NVIDIA/apex.git
$ pip install -v --disable-pip-version-check --no-cache-dir ./apex
$ bash setup.sh
```

### Install requirements

[Permalink: Install requirements](https://github.com/B05901022/VOCANO#install-requirements)

```
$ pip install -r requirements.txt -f https://download.pytorch.org/whl/torch_stable.html
```

## How to run

[Permalink: How to run](https://github.com/B05901022/VOCANO#how-to-run)

We provided a preprocessing code and a transcription which includes the whole pipeline. Preprocessing can extract numpy feature and pitch contour for our second phase note segmentation, which you can set `-use_pre` flag for using pre-extracted informations. Note that our note segmentation model is trained on monophonic data, thus using an additional source separation model is recommended for polyphonic cases. See appendix for more information.

### Preprocessing(Optional)

[Permalink: Preprocessing(Optional)](https://github.com/B05901022/VOCANO#preprocessingoptional)

The preprocessing code extracts CFP feature which is used in our note segmentation model and pitch contour extracted by Patch-CNN.

```
python -m vocano.preprocess -n [output_file_name] -wd [input_wavfile] -s
```

Use `-d` flag to choose which devices to be used. The default device is `-d cpu`, but you can also choose `-d [device id]` to select your gpu or `-d auto` to automatically select the least used gpu (only for Linux). Use `-use_cp` to enable gpu acceleration for feature extraction when cupy is installed. Set `-bz [batchsize] -nw [num_workers] -pn` to fit your device while feeding data.

### Transcription

[Permalink: Transcription](https://github.com/B05901022/VOCANO#transcription)

The transcription code executes the full pipeline which includes preprocessing and note segmentation.

```
python -m vocano.transcription -n [output_file_name] -wd [input_wavfile]
```

If preprocessing is done before transcription, set `use_pre` flag to skip the step. Device can also be selected by setting the `-d` flag. Cupy can also be enabled by `-use_cp` flag. Set `-bz [batchsize] -nw [num_workers] -pn -al [amp_level]` to fit your device while feeding data and inferencing.

If you have a better melody transcription model or groundtruth melody, you can also convert extracted melody into our form (see Appendix), and set `-pd [your_pitch_directory]`.

Transcribed results can be found under `VOCANO/generated/wav/` and `VOCANO/generated/midi/`.

## Appendix

[Permalink: Appendix](https://github.com/B05901022/VOCANO#appendix)

### Source separation for polyphonic vocal

[Permalink: Source separation for polyphonic vocal](https://github.com/B05901022/VOCANO#source-separation-for-polyphonic-vocal)

Recently, multiple source separation models like [Demucs](https://github.com/facebookresearch/demucs) are developed which gives clear vocal separation results that fits in our model. Vocal files preprocessed by source separation methods are expected to give more promising results on polyphonic audio files. Note that extracted vocal files should be in .wav format. Results transcribed with demucs and our work can be seen in our demo section.

### Using your own melody extraction model

[Permalink: Using your own melody extraction model](https://github.com/B05901022/VOCANO#using-your-own-melody-extraction-model)

If you wish to use your own melody extraction model, please export your extracted pitch in length of our extracted feature (feature.shape\[1\]), and data in Hertz unit. The dtype of exported pitch should be np.float64.

## Citation

[Permalink: Citation](https://github.com/B05901022/VOCANO#citation)

If you find our work useful, please consider citing our paper.

- VOCANO

```
@inproceedings{vocano,
	title={{VOCANO}: A Note Transcription Framework For Singing Voice In Polyphonic Music},
	author={Hsu, Jui-Yang and Su, Li},
	booktitle={Proc. International Society of Music Information Retrieval Conference (ISMIR)},
	year={2021}
}
```

- Omnizart

```
@article{wu2021omnizart,
	title={Omnizart: A General Toolbox for Automatic Music Transcription},
	author={Wu, Yu-Te and Luo, Yin-Jyun and Chen, Tsung-Ping and Wei, I-Chieh and Hsu, Jui-Yang and Chuang, Yi-Chin and Su, Li},
	journal={arXiv preprint arXiv:2106.00497},
	year={2021}
}
```

## About

VOCANO: A note transcription framework for singing voice in polyphonic music

### Resources

[Readme](https://github.com/B05901022/VOCANO#readme-ov-file)

[MIT license](https://github.com/B05901022/VOCANO#MIT-1-ov-file)

[Activity](https://github.com/B05901022/VOCANO/activity)

### Stars

**73** stars

### Watchers

**3** watching

### Forks

[**6** forks](https://github.com/B05901022/VOCANO/forks)

[Report repository](https://github.com/contact/report-content?content_url=https%3A%2F%2Fgithub.com%2FB05901022%2FVOCANO&report=B05901022+%28user%29)

## [Releases](https://github.com/B05901022/VOCANO/releases)

No releases published

## [Contributors](https://github.com/B05901022/VOCANO/graphs/contributors) 1 (1)

- [![@B05901022](https://avatars.githubusercontent.com/u/43320894?s=64&v=4)](https://github.com/B05901022) [**B05901022** AustinHsu](https://github.com/B05901022)

## Languages

- [Python93.1%](https://github.com/B05901022/VOCANO/search?l=python)
- [Jupyter Notebook6.9%](https://github.com/B05901022/VOCANO/search?l=jupyter-notebook)

You can’t perform that action at this time.