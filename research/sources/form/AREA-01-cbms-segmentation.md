Source: https://transactions.ismir.net/articles/10.5334/tismir.167
Title: Barwise Music Structure Analysis with the Correlation Block-Matching Segmentation Algorithm | Transactions of the International Society for Music Information Retrieval
Fetched: 2026-12-05T22:06:38.969Z

[Skip to main content](https://transactions.ismir.net/articles/10.5334/tismir.167#main-content)

[![Society Logo](https://storage.googleapis.com/jnl-up-j-tismir-public/journals/1/societyLogoImage_en_US.png?t=1796508360000)](http://www.ismir.net/)

[![Journal Name Logo](https://storage.googleapis.com/jnl-up-j-tismir-public/journals/1/pageHeaderLogoImage_en_US.png?t=1796508360000)](https://transactions.ismir.net/en)

# Transactions of the International Society for Music Information Retrieval

[Start Submission](https://account.transactions.ismir.net/index.php/up-j-tismir/submission/wizard) [Become a Reviewer](https://account.transactions.ismir.net/index.php/up-j-tismir/user/profile?intent=reviewer#roles)

[![Ubiquity Press logo](https://storage.googleapis.com/jnl-up-j-tismir-public/journals/1/pressLogoImage_en_US.png?t=1796508360000)](https://ubiquitypress.com/)

Reading:Barwise Music Structure Analysis with the Correlation Block-Matching Segmentation Algorithm

- Download


[XML (English)](https://transactions.ismir.net/articles/167/files/65689994cd011.xml) [PDF (English)](https://transactions.ismir.net/articles/167/files/6568850f5d6de.pdf)


- Transactions of the International Society for Music Information Retrieval











This page is for printing. If you wish to read this article, please [visit its full version](https://transactions.ismir.net/en/articles/10.5334/tismir.167).

















# Barwise Music Structure Analysis with the Correlation Block-Matching Segmentation Algorithm



Axel MarmoretJérémy E. CohenFrédéric Bimbot





## Abstract



Music Structure Analysis (MSA) is a Music Information Retrieval task consisting of representing a song in a simplified, organized manner by breaking it down into sections typically corresponding to “chorus”, “verse”, “solo”, etc. In this work, we extend an MSA algorithm called the Correlation Block-Matching (CBM) algorithm introduced by (Marmoret et al., 2020, 2022b). The CBM algorithm is a dynamic programming algorithm that segments self-similarity matrices, which are a standard description used in MSA and in numerous other applications. In this work, self-similarity matrices are computed from the feature representation of an audio signal and time is sampled at the bar-scale. This study examines three different standard similarity functions for the computation of self-similarity matrices. Results show that, in optimal conditions, the proposed algorithm achieves a level of performance which is competitive with supervised state-of-the-art methods while only requiring knowledge of bar positions. In addition, the algorithm is made open-source and is highly customizable.











Year: 2023

[Volume: 6 Issue: 1](https://transactions.ismir.net/en/6/volume/6/issue/1)

Page/Article: 167–185

[DOI: 10.5334/tismir.167](https://doi.org/10.5334/tismir.167)

Accepted on Nov 2, 2023



Published on Nov 30, 2023



Peer Reviewed





[CC Attribution 4.0](https://creativecommons.org/licenses/by/4.0)



















## 1\. Introduction



Citing Paulus et al. (**[2010](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B27)**), “\[…\] it is the structure, or the relationships between the sound events that create musical meaning”. In that sense, researchers in MIR developed the Music Structure Analysis (MSA) task, which focuses on the retrieval of the _structure_ in a song. Music structure is ill-defined, but is generally viewed as a hierarchical description, from the level of notes to the level of the song itself (**[McFee et al., 2017](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B22)**; **[Nieto et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B24)**). A tentative definition is that structure is _a simplified representation of the organization of the song_.



In that sense, motifs which arise from the organization of notes are a first level of structure. These motifs create patterns, progressions and phrases. In general, the highest level of structure defines musical sections, corresponding to “chorus”, “verse” and “solo”, which is a macroscopic description of music (**[Sargent et al., 2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**). Some work focuses on estimating structure in its hierarchical nature ( _e.g_. **[McFee and Ellis, 2014a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B20)**, **[b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B21)**; **[de Berardinis et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B8)**; **[Salamon et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B29)**), but this work focuses on a “flat” level of segmentation, _i.e_. a macroscopic level, corresponding to musical sections. Facing the high diversity of music, and the many ways structure can be designed, we restrict this work to the study of Western modern (and in particular Western Popular) music. In particular, this work relies on both the RWC Pop (**[Goto et al., 2002](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B11)**) and the SALAMI (**[Smith et al., 2011](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B33)**) datasets, which are open-source and standard datasets in MSA.



MSA is subdivided into two subtasks, not necessarily mutually exclusive: the **boundary retrieval** task and the **segment labelling** task. The boundary retrieval task consists in estimating the boundaries between different sections, hence partitioning music into several non-overlapping segments, covering the entire song. The segment labelling task consists in grouping similar segments with the same label, typically letters such as ‘A’, ‘B’, ‘C’, etc. In this article, only the boundary retrieval task is considered. A schematic example of musical structure is presented in [Figure 1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F1).



![A schematic example of musical structure](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688d94c3a6d.png)









Figure 1
A schematic example of musical structure.






### 1.1 Related work



Algorithms aimed at solving MSA are designed according to one or several criteria among the following: **homogeneity, novelty, repetition** and **regularity** (**[Nieto et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B24)**). The homogeneity criterion assumes that a section consists of similar musical elements (notes, chords, tonality, timbre, …). Novelty is the counterpart of homogeneity: this criterion considers that boundaries are located primarily between consecutive musical elements that are highly dissimilar. A high novelty is salient between two distinct homogeneous zones (“break” of homogeneity), and conversely, homogeneity is evaluated within successive dissimilar portions in the song. The third criterion, repetition, relies on a global approach to the song. The rationale is that a motif ( _e.g_. a melodic line) may be time-varying (and thus heterogeneous), but can define a segment if it is repeated across the song (for example, a chorus). The repetition criterion may also be used to partition long segments into smaller repeated segments. Finally, the regularity criterion assumes that, within a song (and even within a musical genre), segments should be of comparable size.



Many MSA algorithms make use of matrices representing the similarity and dissimilarity in music, sometimes referred to as “self-distance matrices” (**[Paulus et al., 2010](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B27)**), “self-similarity matrices” (**[Nieto et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B24)**), “recurrence matrices” or “pair-wise frame similarities” (**[McFee and Ellis, 2014a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B20)**). These representations differ in their details, but share the same conceptual idea of computing some form of similarity (or, conversely, some form of distance) between the different frames of music, and representing it in a square matrix (its size being the number of frames). In this work, we will use the term “self-similarity matrix”.



As a particular example, the novelty kernel (**[Foote, 2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**), which may be some of the earliest work on audio MSA, estimates boundaries as points of high dissimilarity between the recent past and the near future, by applying a square kernel matrix on the diagonal of the self-similarity matrix. This kernel works ideally when the recent past and the near future are homogenous in their respective neighborhoods, but very dissimilar with each other. In practice, this kernel is convolved with the self-similarity matrix of the song, centered on the diagonal, which gives a “novelty” value for each temporal sample of the song, finally post-processed into boundaries with a thresholding operation.



While this technique is rather simple, it is still used as a standard segmentation tool in recent work ( _e.g_. **[McCallum, 2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B19)**; **[Wang et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**) focusing on improving the boundary retrieval performance by enhancing the self-similarity matrix. In particular, both of these works belong to the domain of representation learning (**[Bengio et al., 2013](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B2)**), consisting of designing machine learning algorithms to learn relevant representations instead of focusing on solving a particular task. In that context, using prior knowledge, both McCallum (**[2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B19)**) and Wang et al. (**[2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**) design neural network architectures and optimization schemes with the objective to obtain enhanced (nonlinear) similarity functions, more prone to highlight the structure in the self-similarity matrices.



Notably, McCallum (**[2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B19)**) develops an unsupervised learning scheme where the prior knowledge enforced in the representation is based on the proximity of samples: the closer the frames in the song, the more probable they belong to the same segment. In the same spirit, Wang et al. (**[2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**) develop a supervised learning scheme: the neural network learns representations where segments annotated with the same label are close, and segments annotated differently are far apart. The rationale for both methods is to learn a similarity function which is not only representing the feature-wise correspondence of two music frames, but can also discover frequent patterns in the learning samples.



McFee and Ellis (**[2014a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B20)**) propose an algorithm based on spectral clustering, aiming at interpreting the repetitive patterns in a song as principally connected vertices in a graph. The structure is then obtained by studying the eigenvectors of the Laplacian of this graph, forming cluster classes for segmentation. This technique is amongst the best-performing unsupervised techniques nowadays, and was improved by recent work by Salamon et al. (**[2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B29)**), which replaces or enhances the acoustic features on which spectral clustering is applied with nonlinear embeddings, learned by means of a neural network.



Serrà et al. (**[2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B31)**) develop “Structural Features”, which, by design, encode both repetitive and homogeneous parts. The rationale of these features is to compute the similarity between bags of instances, composed of several consecutive frames. In that sense, the similarity encodes the repetition of any sequence, which can be stationary (homogeneity) or varying (repetition). Boundaries are obtained as points of high novelty between consecutive structural features.



Finally, Grill and Schlüter (**[2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**) develop a Convolutional Neural Network (CNN) which outputs estimated boundaries. This CNN is one of the few techniques which does not compute a self-similarity matrix to later post-process it into boundaries, but it still uses self-similarities as input. The network is supervised on two-level annotations, on the SALAMI dataset (**[Smith et al., 2011](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B33)**), and, according to the authors, using these two levels of annotations is beneficial to the performance.



While many algorithms are devoted to the task of boundary retrieval (see for instance literature reviews from Paulus et al. (**[2010](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B27)**) and from Nieto et al. (**[2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B24)**)), research is still conducted towards more effective estimation algorithms. As presented above, in the past decade, research has mainly shifted from unsupervised to supervised algorithms, _i.e_. from low-informed estimation algorithms, generally designed with strong hypotheses, to algorithms which take advantage of (generally huge) annotated databases to learn mappings between the musical features and annotated structural elements. While this shift has resulted in more effective algorithms, it has the disadvantages of requiring large training datasets, and reproducing potential bias in relation to the annotations, known to be prone to high subjectivity and ambiguity (**[Nieto et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B24)**).







### 1.2 Contributions



In order to improve unsupervised algorithms, we propose in this article a novel approach based on the Correlation “Block-Matching” (CBM) algorithm. This algorithm was briefly introduced in previous work (**[Marmoret et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**) and is worth a more detailed presentation, which is one of the objectives of this work. Firstly, in line with the findings in (**[Marmoret et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**), we conjecture that the bar-scale is the most appropriate temporal scale from which to infer structure in Western modern music, and we present a framework which inherently processes music at this temporal scale. To the best of our knowledge, only a few works used such a hypothesis ( _e.g_. **[Wang et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**; **[Marmoret et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**). This hypothesis is supported by experiments which compare segmentation performance when aligning state-of-the-art algorithms and the CBM algorithm on either the beat or the bar-scale. We show a consistent advantage for the bar-scale alignment approach.



The CBM algorithm estimates the musical structure based on the principles introduced in the work of Jensen (**[2006](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B14)**), later extended by Sargent et al. (**[2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**). In a nutshell, the CBM algorithm is based on the definition of a score function (further denoted as _u_) applied to segments, with the overall segmentation of the song resulting in the maximum total score of the set of segments. This defines an optimization problem, which can be solved by dynamic programming.



The novelty of the CBM algorithm lies in its ability to extend previous work by incorporating new hypotheses regarding the design of the score function _u_. As a consequence, the algorithm is highly customizable and can be tailored to specific hypotheses and applications, which is a potential area for future research. We also present a study of different similarity functions to account for the similarity between musical features, and notably the Radial Basis function, which, to the best of our knowledge, was never previously used for MSA. Finally, we present experimental results which appear competitive with the most effective algorithm known to date (**[Grill and Schlüter, 2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**).



The CBM algorithm is unsupervised in the sense that the segment boundaries are estimated as solutions of an optimization problem which does not depend explicitly on annotated examples. Nonetheless, in order to accurately tune internal hyperparameters, the following experiments are carried out by separating data between a “train” and a “test” dataset. In addition, we acknowledge that we use a learning-based toolbox for the bar estimation, but this toolbox is independent from our work. In that sense, although we label this algorithm as “unsupervised”, it could also arguably be qualified as “weakly-” or “semi-” supervised.



This article is organized as follows: Section 2 presents in more detail the hypotheses and framework to process music in a barwise setting, Section 3 presents the CBM algorithm and Section 4 presents an evaluation of the CBM algorithm on the boundary retrieval task, along with a comparison with state-of-the-art algorithms.









## 2\. Barwise Music Analysis



In most work in MSA (**[Nieto et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B24)**), the signal of a song is represented as time-sampled features, related to some extent to the frequency content of the song’s signal. In previous work on MSA, features have been either computed with a fixed hop length, typically between 0.1s and 1s according to Paulus et al. (**[2010](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B27)**), or (in more recent work), aligned on beats (**[McCallum, 2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B19)**; **[Wang et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**; **[Salamon et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B29)**). Beat alignment is musically-relevant because it aligns the features and the estimations with respect to a time segmentation consistent with music performance. In this work, we hypothesize that the bar-scale is more relevant than the beat-scale to study MSA in Western modern music.



Bars seem well suited to express patterns and sections in Western modern music. Indeed, in Western musical notation, musical note lengths are expressed relatively to beats, and beats are combined to form bars. Bars finally segment the musical scores (with vertical lines), and similarities occur generally across different bars (which is particularly visible by the use of repeat bars, or symbols as “Dal Segno”, “Da Capo”, etc). In addition, the intuition that musical sections are synchronized on downbeats is experimentally confirmed by Mauch et al. (**[2009](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B18)**) and Fuentes et al. (**[2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B10)**), where the use of structural information improves the estimation of downbeats. Experiments supporting this hypothesis are presented in Section 2.3.



The direct drawback of barwise alignment is the need for a powerful tool to estimate bar boundaries. In this work, we use the _madmom_ toolbox (**[Böck et al., 2016a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B5)**), which uses a neural network to perform bar estimation (**[Böck et al., 2016b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B6)**). In the 2016 MIREX contest,[1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n1) which was the last edition of the contest comparing downbeat estimation algorithms, this neural network obtained the best performance, and can hence be considered as one of the state-of-the-art algorithms for the task. Even if some algorithms obtained better performance since ( _e.g_. **[Böck and Davies, 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B3)**; **[Oyama et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B26)**; **[Hung et al., 2022](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B13)**), we consider that the _madmom_ toolbox achieves a satisfactory level of performance for our intended application.





### 2.1 Barwise TF Matrix



In this work, we represent music as barwise spectrograms, and more particularly as a **Barwise TF matrix**, following Marmoret et al. (**[2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**). The Barwise TF matrix consists of a matrix of size _B × TF_, _B_ being the number of bars in the song ( _i.e_. a dimension accounting for the bar-scale), and _TF_ the vectorization of both time (at bar-scale) and feature dimensions (representing the frequency to some extent) into a unique Time-Frequency dimension. The number of time frames per bar is fixed to _T =_ 96, as in Marmoret et al. (**[2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**). Following the work of Grill and Schlüter (**[2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**), the signal is represented in log mel features, _i.e_. the logarithm of mel coefficients, expressed with _F =_ 80 mel coefficients, but any other feature representation could be used instead. The rationale for using log mel spectrograms is that they lead to high segmentation performance (**[Grill and Schlüter, 2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**; **[Nieto et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B24)**) while constituting a compact spectral representation, suited for music analysis.







### 2.2 Barwise Self-Similarity Matrix



As stated in Section 1.1, a common representation in MSA is the self-similarity matrix, representing the similarities at the scale of the song. An idealized self-similarity matrix, extracted from Paulus et al. (**[2010](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B27)**), is presented in [Figure 2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F2). Similar passages are identified by two typical shapes: **blocks** and **stripes**. A block is a square (or a rectangle) in the self-similarity matrix, representing a zone of high inner-similarity, _i.e_. several consecutive frames which are highly similar, hence corresponding to the homogeneity criterion. A stripe is a line parallel to the main diagonal representing a repetition of the content, _i.e_. a pattern of several frames repeated in the same order, hence corresponding to the repetition criterion. As a general trend, the segmentation algorithms using self-similarity matrices are designed so as to retrieve segments based on blocks and stripes.



![An idealized self-similarity matrix, extracted from Paulus et al. (2010)](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688dbd29510.png)









Figure 2
An idealized self-similarity matrix, extracted from Paulus et al. (**[2010](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B27)**).




Given a Barwise TF matrix X∈ℝB×TF\\\[\
X \\in \\mathbb{R}^{B \\times TF}\
\\\], the self-similarity matrix of _X_ is defined as A(X)∈ℝB×B\\\[\
A(X) \\in \\mathbb{R}^{B \\times B}\
\\\] where each coefficient ( _i, j_) represents the similarity between vectors Xi,Xj∈ℝTF\\\[\
{X\_i},{X\_j} \\in \\mathbb{R}^{TF}\
\\\]. Self-similarity matrices are computed from the Barwise TF representation of the song, therefore, each coefficient in the self-similarity matrix represents the feature-wise similarity for a pair of bars.



The similarity between two vectors is subject to a similarity function (the dot product for instance), and, as a consequence, different self-similarity matrices can be constructed. The main diagonal in a self-similarity matrix represents the self-similarity of each vector, and is in general (and in this work in particular) normalized to one. This work studies three different similarity functions, namely the Cosine, Autocorrelation and RBF similarity functions. The latter two represent novel contributions compared to our previous work (**[Marmoret et al., 2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**).





#### 2.2.1 Cosine self-similarity matrix



The Cosine similarity function computes the normalized dot product between two vectors, and leads to the Cosine self-similarity matrix, denoted as _Acos_( _X_). Practically, denoting as X˜\\\[\
\\tilde X\
\\\] the row-wise _l_ 2-normalized version of _X_ ( _i.e_. the matrix _X_ where each row has been divided by its _l_ 2-norm), the Cosine self-similarity matrix is defined as Acos(X)=X˜X˜⊺\\\[\
{A\_{\\cos }}(X) = \\tilde X{\\tilde X^T}\
\\\], or, elementwise, for 1 ≤ _i, j_ ≤ _B_:





(1)



Acos(X)ij=Xi,Xj∥Xi∥2∥Xj∥2=∑k=1TFX˜ikX˜jk.


\\\[\
{A\_{\\cos }}{(X)\_{ij}} = \\frac{{\\left\\langle {{X\_i},{X\_j}} \\right\\rangle }}{{\\parallel {X\_i}{\\parallel \_{\\,2}}\\,\\parallel {X\_j}{\\parallel \_{\\,2}}}} = \\sum\\limits\_{k = 1}^{TF} {{{\\tilde X}\_{ik}}} {\\tilde X\_{jk}}.\
\\\]









#### 2.2.2 Autocorrelation self-similarity matrix



The Autocorrelation similarity function is defined for 2 bars _Xi_ and _Xj_ as corr(Xi,Xj)=(Xi−x¯)(Xj−x¯)⊺\\\[\
{\\rm{corr}}({X\_i},{X\_j})\\; = \\;({X\_i} - \\bar x){({X\_j} - \\bar x)^T}\
\\\], denoting as x¯∈ℝTF\\\[\
\\bar x \\in \\mathbb{R}^{TF}\
\\\] the mean of all bars in the song.



The barwise Autocorrelation similarity function yields the Autocorrelation self-similarity matrix _A_ corr( _X_) as:





(2)



Acorr(X)ij=Xi−x¯,Xj−x¯∥Xi−x¯∥2∥Xj−x¯∥2.


\\\[\
{A\_{{\\rm{corr}}}}{(X)\_{ij}} = \\frac{{\\left\\langle {{X\_i} - \\bar x,{X\_j} - \\bar x} \\right\\rangle }}{{\\parallel {X\_i} - \\bar x{\\parallel \_{\\,2}}\\,\\parallel {X\_j} - \\bar x{\\parallel \_{\\,2}}}}.\
\\\]





In other words, the Autocorrelation matrix is exactly the Cosine self-similarity matrix of the centered matrix X−1B⊺x¯,i.e.Acorr(X)=Acos(X−1B⊺x¯)\\\[\
X\\; - {\\mathbb 1}\_B^T\\;\\bar x,{\\rm{ }}i.e.{\\rm{ }}{A\_{{\\rm{corr}}}}(X)\\,\\; = \\;\\,{A\_{\\cos }}(X - {\\mathbb 1}\_B^T\\bar x)\
\\\].







#### 2.2.3 RBF self-similarity matrix



Kernel functions are symmetric positive definite or semi-definite functions. In machine learning, kernel functions are generally used to represent data in a high-dimensional space (sometimes infinite), enabling a nonlinear processing of data with linear methods ( _e.g_. nonlinear classification with Support Vector Machines, SVM).



The Radial Basis Function (RBF) kernel is a kernel function defined as RBF(Xi,Xj)=exp(−γ∥Xi−Xj∥22),γ\\\[\
{\\rm{RBF}}({X\_i},{X\_j})\\; = \\;\\exp ( - \\gamma \\parallel {X\_i} - {X\_j}\\parallel\_2^2),\\,\\,\\gamma\
\\\] being a user-defined parameter. The RBF can be used as a similarity function between two bars _Xi_ and _Xj_, hence defining the RBF self-similarity matrix _A_ RBF( _X_) as:





(3)



ARBF(X)ij=RBF(X˜i,X˜j)=exp−γXi∥Xi∥2−Xj∥Xj∥222.


\\\[\
{A\_{{\\rm{RBF}}}}{(X)\_{ij}} = {\\rm{RBF}}({\\tilde X\_i},{\\tilde X\_j}) = \\exp \\left( { - \\gamma \\left\\\| {\\frac{{{X\_i}}}{{\\parallel {X\_i}{\\parallel \_{\\,2}}}} - \\frac{{{X\_j}}}{{\\parallel {X\_j}{\\parallel \_{\\,2}}}}} \\right\\\|\_2^2} \\right).\
\\\]





Bars are normalized by their _l_ 2 norm in the computation of _A_ RBF, in order to limit the impact of variations of power between bars. The self-similarity of a bar is equal to _e0_ =1.



Parameter _γ_ is set relatively to the standard deviation of the pairwise Euclidean distances of all bars in the original matrix (self-distances excluded), to adapt the shape of the exponential function to the relative distribution of distances in the song. Hence, denoting as: σ=std1≤i,j≤Bi≠jXi∥Xi∥2−Xj∥Xj∥222,wesetγ=12σ\\\[\
\\sigma \\; = \\;\\mathop {{\\rm{std}}}\\limits\_{\\mathop {1 \\le i,j \\le B}\\limits\_{i \\ne j} } \\left( {\\left\\\| {{\\textstyle{{{X\_i}} \\over {\\parallel {X\_i}{\\parallel \_{\\,2}}}}} - {\\textstyle{{{X\_j}} \\over {\\parallel {X\_j}{\\parallel \_{\\,2}}}}}} \\right\\\|\_2^2} \\right),\\;{\\rm{we}}\\;{\\rm{set}}\\;\\gamma \\; = \\;{\\textstyle{1 \\over {2\\sigma }}}\
\\\].



The RBF function may be useful for MSA as the self-similarity of dissimilar elements fades rapidly due to the properties of the exponential function. Hence, the RBF similarity function emphasizes similar components ( _i.e_. homogeneous zones). The three self-similarities are presented in [Figure 3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F3), on the Barwise TF of song _POP01_ from RWC Pop.



![Cosine, Autocorrelation and RBF self-similarities for the song POP01 of RWC Pop](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688de8d7485.png)









Figure 3
Cosine, Autocorrelation and RBF self-similarities for the song _POP01_ of RWC Pop.










### 2.3 Barwise MSA Experiments



Section 2 is based on the hypothesis that the bar-scale is more relevant than other time discretizations (in particular the beat-scale) to study MSA in Western modern music. To support this hypothesis, we present hereafter three experiments studying the differences in performance between beat-aligned and barwise-aligned estimations.





#### 2.3.1 Aligning the annotations on the downbeats



As a preliminary experiment to study the impact of barwise alignment on the segmentation quality, we evaluate the loss in performance when aligning annotations on downbeats for both the RWC Pop (**[Goto et al., 2002](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B11)**) and SALAMI (**[Smith et al., 2011](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B33)**) datasets. In this experiment, each annotation is aligned with the closest estimated downbeat, and the barwise-aligned annotations are compared with the initial annotation using the standard metrics P0.5s, R0.5s, F0.5s and P3s, R3s, F3s (detailed in Section 4.1). Results are presented in [Table 1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T1). The RWC Pop annotations are barely impacted by the barwise alignment, suggesting that annotations are precisely located on downbeats. A loss in performance with short tolerances is observed on the annotations of the SALAMI dataset, either suggesting imprecise bar estimations or boundaries not located on the downbeats. Still, the levels of performance exhibited in [Table 1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T1) largely outperform the current state-of-the-art (≈ 80% _vs_ ≈ 54% for the F0.5s metric, respectively for the downbeat-aligned annotations in [Table 1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T1) and for Grill and Schlüter (**[2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**), whose results are presented in [Figure 12](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F12)). In that sense, the loss in performance induced by downbeat alignment may be compensated if estimations are indeed more precise due to this alignment.









Table 1



Standard metrics (see Section 4.1) when aligning the reference annotations on the downbeats (compared to the original annotations).







|     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset |  | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| SALAMI | Annotation 1 | 82.47% | 82.14% | 82.30% | 99.94% | 99.56% | 99.74% |
|  | Annotation 2 | 80.97% | 80.92% | 80.94% | 99.92% | 99.84% | 99.88% |
| RWC Pop |  | 96.46% | 96.21% | 96.33% | 100% | 99.73% | 99.86% |
| * * * |

















#### 2.3.2 Downbeat-alignment for several state-of-the-art algorithms



A second experiment consists of post-processing the boundary estimations of three unsupervised state-of-the-art algorithms (**[Foote, 2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**; **[McFee and Ellis, 2014a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B20)**; **[Serrà et al., 2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B31)**), computed with the _MSAF_ toolbox (**[Nieto and Bello, 2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B23)**), by aligning each boundary with the closest estimated downbeat. As these algorithms originally use beat-aligned features (resulting in beat-aligned estimations), this experiment compares beat-aligned estimations with downbeat-aligned estimations. Segmentation scores are presented in [Figure 4](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F4) for both SALAMI and RWC Pop datasets.



![Segmentation results of state-of-the-art algorithms with different time discretizations](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688e1792e2e.png)









Figure 4
Segmentation results of state-of-the-art algorithms on the SALAMI-test and RWC Pop datasets, for beat-aligned (original) _vs_. downbeat-aligned boundaries. The SALAMI-test dataset is defined by Ullrich et al. (**[2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B35)**), and introduced in Section 4.2.1.




Results show that aligning estimated boundaries on downbeats results in a strong increase in performance for F0.5s, and to comparable results for F3s, on both datasets. Hence, aligned on downbeats, estimations are more accurate, but the F3s metric is not significantly impacted by this alignment. These results suggest that downbeat-alignment is beneficial on these datasets.







#### 2.3.3 Focusing on Foote’s algorithm



Finally, a third experiment compares the results obtained with different time discretizations for Foote’s algorithm (**[Foote, 2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**), implemented in the _MSAF_ toolbox (**[Nieto and Bello, 2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B23)**). In particular, this experiment compares the results when self-similarities are computed with beat-aligned and downbeat-aligned features.



As presented in Section 1.1, Foote’s algorithm estimates boundaries as points of high novelty. A novelty score is computed at each point of the self-similarity matrix by applying a kernel matrix, and this novelty score is finally post-processed into boundaries with a thresholding operation. In the original implementation, the Cosine self-similarity is computed on beat-synchronized features, _i.e_. one feature per beat. In this experiment, beats are estimated with the algorithm of Böck et al. (**[2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B4)**), which is one of the state-of-the-art algorithms in beat estimation, and is implemented in the _madmom_ toolbox.



As in Section 2.3.2, the original results are compared with the ones obtained when aligning the estimations on downbeats. In addition, we compare the beat-synchronized results with two new feature processing approaches: **bar-synchronized features**, _i.e_. one feature per bar (instead of one per beat), and the **Barwise TF matrix**,[2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n2) introduced in Section 2.2.



The kernel is of size 66 for the beat-synchronized features (as originally set in _MSAF_), and is of size 16 for both the bar-synchronized features and the Barwise TF matrix. Results are presented in [Tables 2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T3), respectively for the SALAMI-test and the RWC Pop dataset. In order to fairly compare the algorithms, we also fitted two hyperpameters of the original _MSAF_ implementation for the bar-scale, namely the size of median filtering applied to the input spectrogram and the standard deviation in the Gaussian filter applied to the novelty curve. These parameters were fitted in a train/test fashion, as detailed in Section 4.2.1.









Table 2



Different time synchronizations for the Foote (2000) algorithm on the SALAMI-test dataset. The SALAMI-test dataset is defined by Ullrich et al. (2014), and introduced in Section 4.2.1.







|     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Time synchronization |  | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beat-synchronized | Original | 26.98% | 34.58% | 29.21% | 50.10% | 63.30% | 54.02% |
|  | Re-aligned on downbeats | 31.05% | 39.15% | 33.33% | 50.08% | 62.95% | 53.78% |
| Bar-synchronized |  | 37.68% | 36.36% | 35.97% | 58.06% | 56.11% | 55.57% |
| Barwise TF Matrix |  | **39.22%** | **42.66%** | **39.67%** | **59.60%** | **64.82%** | **60.36%** |
| * * * |



















Table 3



Different time synchronizations for the Foote (2000) algorithm on the RWC Pop dataset.







|     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Time synchronization |  | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beat-synchronized | Original | 31.86% | 24.38% | 27.29% | 67.21% | 51.92% | 57.95% |
|  | Re-aligned on downbeats | 42.30% | 32.82% | 36.52% | 66.67% | 51.44% | 57.44% |
| Bar-synchronized |  | 43.53% | 26.32% | 32.46% | 69.25% | 42.22% | 51.97% |
| Barwise TF Matrix |  | **53.09%** | **37.19%** | **43.30%** | **79.35%** | **56.03%** | **65.04%** |
| * * * |













Both [Tables 2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T3) conclude in the same direction: the best performance for the F0.5s and F3s metrics is obtained with the Barwise TF matrix. Similarly to Section 2.3.2, aligning beat-aligned estimations to downbeats in post-processing increases the performance for the F0.5s metric, indicating more precise estimations. It is worthwile noting that, using bar-synchronized instead of beat-synchronized features increases the performance on the SALAMI dataset, while it decreases it on the RWC Pop dataset.



However, the Barwise TF matrix representation appears to be beneficial for MSA on both datasets. In future experiments, we denote as “Foote-TF” the condition where Foote’s algorithm is applied to the Barwise-TF matrix, whose results are shown in [Tables 2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T3).











## 3\. Correlation “Block-Matching” Algorithm



With a self-similarity matrix as input, the Correlation “Block-Matching” segmentation algorithm (CBM) estimates boundaries by means of dynamic programming. This algorithm is detailed in this section, along with a study of important parameter settings which were not discussed in the previous work (**[Marmoret et al., 2020](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**), such as the block weighting kernels and the penalty functions. The CBM algorithm estimates boundaries based on the homogeneity/novelty and regularity criteria. The principles of dynamic programming are presented first, followed by the definition of a score function _u_ applied on segments.





### 3.1 Dynamic Programming for Boundary Retrieval





#### 3.1.1 Boundary retrieval problem



Given a music piece (song) sampled in time as _N_ time steps, the subtask of boundary retrieval can be defined as finding a segmentation (set of boundaries) _Z_ representing the start of each segment, _i.e_. Z={ζi∈〚1,N〛,i∈〚1,E〛},E\\\[\
Z\\; = \\,\\,\\;\\{ {\\zeta \_i} \\in \[\\kern-0.15em\[ 1,\\,\\,N \]\\kern-0.15em\],\\,\\, i \\in \[\\kern-0.15em\[ 1,\\,\\,E \]\\kern-0.15em\]\\},\\,\\,E\
\\\] representing the number of boundaries estimated in this song. The set of admissible segmentations is denoted as Θ, _i.e. Z_ ∈ Θ. Each segment _Si_ is composed of the time steps between two consecutive boundaries, _i.e_. Si={l∈〚1,N〛 \| ζi≤l<ζi+1}\\\[\
{S\_i}\\; = {l \\in \[\\kern-0.15em\[ 1,\\,\\,N \]\\kern-0.15em\] {\\rm{ \| }}{\\zeta \_i} \\le \\,\\,l < {\\rm{ }}{\\zeta \_{i + 1}}\\}\
\\\]. The second bound is exclusive as it represents the start of the next segment _Si_ +1. By definition, _E_ boundaries define _E-_ 1 segments. Boundary _ζi_ is called the **antecedent** of boundary _ζi_ +1.







#### 3.1.2 Barwise boundary retrieval problem



In the proposed barwise paradigm, the song is discretized into _B_ bars using _N = B_ \+ 1 bar boundaries. Hence, the first boundary is the start of the song, _i.e. ζ_ 1 = 1, the last boundary is the end of the last bar in the song,[3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n3) _i.e. ζE = B_ \+ 1, and each boundary is located on a bar, _i.e_. ∀ _i, ζi_ ∈ ⟦1 _, B_ \+ 1⟧. Each segment _Si_ is composed of the bar indices between two consecutive boundaries.



As a consequence, there exists[4](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n4)(B−1E)\\\[\
(\\mathop {B - 1}\\limits\_E )\
\\\] different sets of boundaries composed of exactly _E_ boundaries, and, more generally, at most Σk=0B−1(B−1K)=2B−1\\\[\
\\mathop \\Sigma \\limits\_{k = 0}^{B - 1} (\\mathop {B - 1}\\limits\_K ) = {2^{B - 1}}\
\\\] segmentations for each song. Hence, the segmentation problem admits a finite number of solutions, which can theoretically be solved in a combinatorial way. In practice though, evaluating all possible segmentations leads to an algorithm of exponential complexity O(2B)\\\[\
{\\mathcal O}({2^B})\
\\\], considered intractable in practice.







#### 3.1.3 Dynamic programming



The boundary retrieval problem can be approached as an optimization problem (**[Jensen, 2006](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B14)**; **[Sargent et al., 2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**). In particular, by associating a score _u_( _S_) to each potential segment _S_, the optimal segmentation _Z\*_ is the segmentation maximizing[5](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n5) the sum of all its segment scores:





(4)



Z\*=argmaxZ∈Θ∑i=1E−1uζi,ζi+1−1=argmaxZ∈Θu(Z)


\\\[\
\\begin{array}{l}\
Z^{\\ast} & = \\mathop {\\rm{argmax}}\\limits\_{\\rm{Z}\\in \\Theta}\\quad \\sum\\limits\_{i = 1}^{E - 1} u \\left(\\left\[\\kern-0.15em\\left\[\\zeta\_i, \\zeta\_{i + 1}-1 \\right\]\\kern-0.15em\\right\]\\right)\\\\
& =\\mathop{\\rm{argmax}}\\limits\_{\\rm{Z} \\in \\Theta} \\quad u(Z)\
\\end{array}\
\\\]





by extending notation _u_ for a set of segments.



The problem can be solved using a dynamic programming algorithm (**[Bellman, 1952](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B1)**; **[Cormen et al., 2009, Chap. 15](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B7)**), the principle of which is to solve a combinatorial optimization problem by dividing it into several independent subproblems. The independent subproblems are formulated in a recursive manner, and their solutions can be stitched together to form a solution to the original problem. Notice that in the current formulation of the segmentation problem, defined in Equation 4, each potential segment is evaluated independently, via its score, and is never compared with the others. In other terms, repetitions of the same section are not considered, while they could inform on the overall structure, typically considering the repetition criterion. Thus, the segmentation problem defined in Equation 4 is a relaxation of the general segmentation problem. This relaxation is considered because it allows to use principles of dynamic programming, by evaluating the score of all segments as independent subproblems. In particular, this relaxed problem is said to exhibit “optimal substructure” (**[Cormen et al., 2009](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B7)**).







#### 3.1.4 Longest-path on a directed acyclic graph



Following the formulation of Jensen (**[2006](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B14)**), the segmentation problem can be reframed into the problem of finding the longest path on a Directed Acyclic Graph (DAG). The rationale of the solution algorithm is that the optimal segmentation up to any given bar _bk_ can be found exactly by recursively evaluating the optimal segmentations up to each antecedent of _bk_, _i.e_. (without any constraint) all bars _bl < bk_, and the score of the segments ⟦ _bl, bk –_ 1⟧. Formally, denoting as Z\[1:bk\]\*\\\[\
Z\_{\[1:{b\_k}\]}^\*\
\\\] the optimal segmentation up to bar _bk_, the CBM algorithm consists of:



1. Lookup for {u(Z\[1:bl\]\*),∀bl<bk}\\\[\
     \\{ u (Z\_{\[1:{b\_l}\]}^\*),\\,\\forall {b\_l} < {b\_k}\\}\
     \\\], _i.e_. the optimal segmentation up to each antecedent, which is stored in an array when first computed,
2. Computing {u(〚bl,bk−1〛),∀bl<bk}\\\[\
     \\{ u( \[\\kern-0.15em\[ {b\_l},\\,\\,{b\_k} - 1 \]\\kern-0.15em\] ),{\\mkern 1mu} \\,\\forall {b\_l} < {b\_k}\\}\
     \\\], _i.e_. the segmentation score between bars _bl_ and _bk_,
3. Finding the best antecedent of _bk_, denoted as ζbk−1\*\\\[\
     \\zeta \_{{b\_k} - 1}^\*\
     \\\], with the following equation:

(5)

ζbk−1\*=argmaxbluZ\[1:bl\]\*+ubl,bk−1.

\\\[\
\\zeta \_{{b\_k} - 1}^\* = \\mathop {{\\rm{argmax}}}\\limits\_{{b\_l}} \\left( {u\\left( {Z\_{\[1:{b\_l}\]}^\*} \\right) + u\\left( {\\left\[\\kern-0.15em\\left\[ {{b\_l}}\
\\right.,{b\_k} - \\left. 1\
\\right\]\\kern-0.15em\\right\]} \\right)} \\right).\
\\\]

Finally, at the last iteration, the algorithm computes the best antecedent for _B_ \+ 1, _i.e_. the last downbeat of the song. Then, recursively, the algorithm is able to backtrack the best antecedent of this antecedent, and so on and so forth back to the first bar of the song, thus providing the optimal segmentation. A graph visualization for a 4-bar example is presented in [Figure 5](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F5). Pseudo-code for the CBM algorithm, assuming that the score function _u_ is given, is detailed in the appendix (Algorithm 1).

![Example of computing an optimal segmentation with 4 bars](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688e4355ed6.png)

Figure 5
Example of computing an optimal segmentation with 4 bars.

In the end, for any bar _bk_, the optimal segmentation up to _bk_ can be computed in O(bk−1)\\\[\
{\\mathcal O}({b\_k} - 1)\
\\\] operations, _i.e_. parsing each antecedent only once. Hence, the solution algorithm boils down to O(B(B+1)2)\\\[\
{\\mathcal O}({\\textstyle{{B(B + 1)} \\over 2}})\
\\\] evaluations, which corresponds to a polynomial complexity. In practice, we even limit the size of admissible segments to be at most 32 bars (set empirically), which further reduces the complexity.

#### 3.2 Score Function

Finally, the segmentation problem boils down to the definition of the score function u(〚i,ζi+1−1〛)\\\[\
u({ \[\\kern-0.15em\[ \_i},\\,\\,{\\zeta \_{i + 1}} - 1 \]\\kern-0.15em\] )\
\\\] for a segment. In the CBM algorithm and following (**[Sargent et al., 2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**), the score of each segment is defined as a mixed score function, presented in Equation 6 as the balanced sum of two terms:

(6)

uζi,ζi+1−1=uKζi,ζi+1−1−λpζi+1−ζi.

\\\[\
u\\left(\\left\[\\kern-0.15em\\left\[\\zeta\_{i}, \\zeta\_{i+1}-1\\right\]\\kern-0.15em\\right\]\\right) = u^{k} \\left\[\\kern-0.15em\\left\[\\zeta\_{i}, \\zeta\_{i+1}-1\\right\]\\kern-0.15em\\right\] - \\lambda p (\\zeta\_{i+1}-\\zeta\_{i}).\
\\\]

The first term, uK(〚ζi,ζi+1−1〛)\\\[\
{u^K}( \[\\kern-0.15em\[ {\\zeta \_i},\\,\\,{\\zeta \_{i + 1}} - 1 \]\\kern-0.15em\] )\
\\\], is based on the homogeneity criterion, and is presented in Section 3.2.1; the second one, p(ζi+1−ζi)\\\[\
p({\\zeta \_{i + 1}} - {\\zeta \_i})\
\\\], is based on the regularity criterion, and is presented in Section 3.2.2. Parameter _λ_ is a balancing parameter.

##### 3.2.1 Block weighting kernels

The first term _uK_ of the score function in Equation 6 is obtained from the self-similarity values within a segment. Practically, given a self-similarity matrix _A_( _X_), the score _uK_( _Si_) of segment Si=〚ζi,ζi+1−1〛\\\[\
{S\_i}\\; = \[\\kern-0.15em\[ {\\zeta \_i},\\,\\;{\\zeta \_{i + 1}} - \\;1 \]\\kern-0.15em\]\
\\\] (of size _n = ζi+_ 1 – _ζi_) is computed by evaluating the self-similarity values restricted to _Si_, _i.e_. A(XSi)=A(X\[ζi:ζi+1−1\])\\\[\
A({X\_{{S\_i}}})\\; = \\;A({X\_{\[{\\zeta \_i}:{\\zeta \_{i + 1}} - 1\]}})\
\\\]. It can be understood as cropping the self-similarity _A_( _X_) on this particular segment, around the diagonal.

The CBM algorithm aims at favoring the homogeneirity, _i.e_. an upper bound on \| _bi–bj_ \| for a pair of bars ( _bi, bj_).

Hence, a band kernel is defined according to its number of bands, denoted as _v_, defining the _v_-band kernel _Kvb_ such that:

(10)

Kijvb=1if 1≤\|i−j\|≤v,0otherwise (i=j or \|i−j\|>v).

Kijvb={1if1≤\|i−j\|≤v,0otherwise(i=jor\|i−j\|>v).

Three band kernels, of size 10, are represented in [Figure 7](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F7). Section 4 presents experiments which compare quantitatively the impact of the number of bands on the segmentation performance.

![Band kernels, of size 10](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688ef40f21c.png)

Figure 7
Band kernels, of size 10.

##### 3.2.2 Penalty functions

Sargent et al. (**[2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**) extended the score function of Jensen (**[2006](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B14)**) to take into account both the homogeneity and the regularity criteria, resulting in Equation 6. In practice, this is obtained through defining a regularity penalty function _p_( _n_), corresponding to the second term in Equation 6, and penalizing segments according to their size _n_, to favor particular sizes.

The penalty function is based on prior knowledge, and aims at enforcing particular sizes of segments, which are known to be typical in a number of music genres, notably Pop music. In particular, [Figure 8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F8) presents the distributions of the sizes of segments, in terms of number of bars, in the annotations of both RWC Pop and SALAMI datasets. It appears that some sizes of segments are much more frequent in the annotations. Hence, penalty functions _p_ can be derived from these distributions.

![Distribution of segment sizes in terms of number of bars, in the annotations](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688f1f9e276.png)

Figure 8
Distribution of segment sizes in terms of number of bars, in the annotations.

Two different penalty functions _p_ are studied in this section, namely the “target-deviation” and “modulo” functions. In what follows, _n_ denotes the size of the segment, _i.e_. n = _ζi_ +1 – _ζi_.

**Target-Deviation Functions** The first set of penalty functions, called “target-deviation” and denoted as _ptd_, is defined by Sargent et al. (**[2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**). Target-deviation functions compute the difference between the size of the current estimated segment and a target size _τ_, raised to the power of a parameter _α_, _i.e. ptd_( _n_) = \| _n_ – _τ_ \| _α_ where parameter _α_ takes typical values in {0.5, 1, 2}. The target size is set by Sargent et al. (**[2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**) to 32, to favor segments of size 32 beats, in line with their respective evaluations of most frequent segment sizes. In our barwise context,[6](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n6) _τ =_ 8, which is the most frequent segment size in both RWC Pop and SALAMI datasets.

This penalty function is adapted to enforce one size in particular, and tends to disadvantage all the others. Hence, this function is adapted to datasets where one size is predominant, which seems true for RWC Pop with MIREX 10 annotations (more than half of the segments in the annotation are of size 8 bars), but not so definite for the SALAMI dataset, where the segment sizes are more balanced between 4, 8, 12 and 16, as presented in [Figure 8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F8). In particular, segments of size 16 are strongly penalized (\|8–16\|α = 8 _α_).

**Modulo function** The second set of penalty functions, called “modulo functions”, is designed to favor particular segment sizes, directly based on prior knowledge. In this study, we only present the “modulo 8” function _pm8_( _n_) based on both RWC Pop and SALAMI annotations. Indeed, in both datasets, most segments are of size 8, and the remaining segments are generally of size 4, 12 or 16. Finally, outside of these sizes, even segments are more frequent than segments of odd sizes. Hence, the modulo 8 function models this distribution, as:

(11)

pm8(n)=0if n=814else, if n≡0mod412else, if n≡0mod21otherwise

pm8(n)={0ifn=814else,ifn≡0(mod4)12else,ifn≡0(mod2)1otherwise

Penalty values for the different cases were set quite intuitively, and would benefit from further investigation.

In order to mitigate both the weighting score function _uK_ and the penalty function _p_, we implemented an additional normalization step based on the weighted values obtained in each song, resulting in the score function defined in Equation 12.

(12)

ζζ〛ζζ〛λζζuζi,ζi+1−1=uKζi,ζi+1−1−umaxK8λpζi+1−ζi,

u(\[\[ζi,ζi+1−1\]\])=uk(\[\[ζi,ζi+1−1\]\])−umaxK8λp(ζi+1−ζi),

In Equation 12, umaxK8umaxK8 is the maximal weighting value obtained by sliding a kernel of size 8 on this self-similarity matrix, _i.e_. the highest score among all possible segments of size 8. This size of 8 for the kernel is chosen as the most frequent segment size in terms of number of bars in both RWC Pop and SALAMI datasets, as presented in [Figure 8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F8). Parameter _λ_ is a constant parameter, which is fitted as detailed in Section 4.

Finally, in the CBM algorithm, the score of each segment is defined as in Equation 12. The first term, _uK_(⟦ _ζi, ζi_ +1 – 1⟧), is a weighting score, measuring the self similarity of the segment. The second term, _p_( _ζi_ +1 – _ζi_), penalizes or favors the segment depending on its size. Both these scores are subject to design choices, which are studied and compared in the subsequent section.

## 4\. Experiments

### 4.1 Evaluation Metrics

The quality of the estimation obtained with the CBM algorithm is evaluated with the Hit-Rate metrics, comparing a set of estimated boundaries with a set of annotations by intersecting them with respect to a tolerance _t_ (Ong and Herrera, 2005; **[Turnbull et al., 2007](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B34)**). In practice, given two sets of boundaries _Ze_ and _Za_ (respectively the sets of estimated and annotated boundaries), an estimated boundary ζζie∈Zeζie∈Ze is considered correct if it is close enough to an annotated boundary ζζja∈Zaζja∈Za (“close enough” meaning that the gap is no larger than the tolerance _t_), _i.e_. if ζ∃ζja∈Za∃ζja∈Za such that ζζζie−ζja≤t\|ζie−ζja\|≤t. Each estimated boundary can be coupled with a maximum of one annotated boundary, and _vice versa_. The set of correct boundaries subject to the tolerance _t_, denoted as _Ct_, contains at most as many elements as the annotations or the estimations, _i.e_. 0≤\|Ct\|≤min(\|Ze\|,\|Za\|)0≤\|Ct\|≤min(\|Ze\|,\|Za\|). In case of perfect concordance between _Ze_ and _Za, Ct = Ze = Za_. In practice, the concordance of _Ct_ with _Ze_ and _Za_ is evaluated by the precision _Pt_, recall _Rt_ and F-measure _Ft_:

  - • Pt=\|Ct\|\|Ze\|Pt=\|Ct\|\|Ze\|, _i.e_. the proportion of accurately estimated boundaries among the total number of estimated boundaries.
  - • Rt=\|Ct\|\|Za\|Rt=\|Ct\|\|Za\|, _i.e_. the proportion of accurately estimated boundaries among the total number of annotated boundaries.
  - • Ft=2PtRtPt+RtFt=2PtRtPt+Rt is the harmonic mean of both aforementioned measures. The harmonic mean is less sensitive to large values than the arithmetic (standard) mean, and is conversely more strongly penalized by low values. Hence, a high F-measure requires both a high recall and a high precision.

These metrics are computed using the _mir\_eval_ toolbox (**[Raffel et al., 2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B28)**).

#### 4.1.1 Tolerances in absolute time

In the boundary retrieval subtask, conventions for the tolerance values are 0.5s (**[Turnbull et al., 2007](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B34)**) and 3s (**[Ong and Herrera, 2005](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B25)**). The 3-second tolerance, citing Ong and Herrera (**[2005](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B25)**), is justified as being equal to “approximately 1 bar for a song of quadruple meter \[NB: 4 beats per bar, _e.g_. 4444 metric\] with 80 bpm in tempo”, while the 0.5 second tolerance is within the order of magnitude corresponding to the beat. In this work, we use both tolerance values to compare our algorithm with the standard algorithms, leading to 6 metrics P0.5s, R0.5s, F0.5s and P3s, R3s, F3s.

#### 4.1.2 Barwise-aligned tolerances

In this work, estimated boundaries are located on downbeat estimates, as explained and motivated in Section 2. In that sense, rather than evaluating the estimates in absolute time, we align each annotation with the closest estimated downbeat, leading to barwise-aligned annotations. This allows us to introduce additional metrics: P0bar, R0bar, F0bar and P1bar, R1bar, F1bar. The first three metrics ( _e.g_. F0bar) consider that the tolerance is set to 0 bars, _i.e_. expecting estimates and annotations to fall precisely on the same downbeat, and the latter three metrics ( _e.g_. F1bar) set the tolerance to exactly one bar between estimates and annotations. In particular, these metrics will be used to compare different settings of our algorithm.

### 4.2 Parametrization of the Algorithm

The CBM algorithm is evaluated on the boundary retrieval task on the entire RWC Pop dataset (**[Goto et al., 2002](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B11)**), and on the test subset of SALAMI (**[Smith et al., 2011](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B33)**), defined by Ullrich et al. (**[2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B35)**). The three similarity functions defined in Section 2.2 are used to compute the self-similarity matrices, namely Cosine, Autocorrelation and RBF. The CBM algorithm itself is subject to the choice of kernel, and particularly to the number of bands when using a band kernel. In addition, the score function depends on the design of the penalty function. Rather than studying all of these parameters at the same time, experiments focus on each aspect independently. In particular, the experiments aim at answering the following three questions:

  - – _Which similarity function is the most suitable for boundary retrieval in our context?_
  - – _Which weighting kernel is the most suitable for boundary retrieval in our context?_
  - – _Which penalty function is the most suitable for boundary retrieval in our context?_

Each question is addressed sequentially, and the conclusion of each question serves as the basis to study the next ones.

#### 4.2.1 Train/test datasets

These questions are addressed by comparing several parameters in a train/test fashion: a subset of the SALAMI dataset, called “SALAMI-train”, is used to evaluate several parameters, and the best one in this subset is evaluated on the remainder of the SALAMI dataset, called “SALAMI-test”, and on the entire RWC Pop dataset. The division between SALAMI-train and SALAMI-test is defined by Ullrich et al. (**[2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B35)**), based on the MIREX evaluation dataset. The details are available online,[7](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n7) and are uploaded along with experimental Notebooks on the open-source dataset.[8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n8) The SALAMI-train dataset contains 849 songs, and the SALAMI-test dataset contains 485 songs.[9](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n9) The entire RWC Pop dataset contains 100 songs, resulting in a total of 585 songs for testing.

#### 4.2.2 Self-similarity matrices

Firstly, we study the impact of the design of the similarity function on the performance of the CBM algorithm. To do so, we use the CBM algorithm with the full kernel, as it does not need the fitting of the number of bands, and we do not use a penalty function. The boundary retrieval performance is presented in [Table 4](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T4) for the train dataset.

Table 4

Boundary retrieval performance with the different self-similarities on the train dataset (Full kernel, no penalty function).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Self-similarity | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| Cosine | **50.83%** | 30.82% | 36.77% | 62.80% | 37.72% | 45.19% |
| Autocorrelation | 32.59% | **64.69%** | 41.30% | 42.10% | **83.73%** | 53.41% |
| RBF | 50.27% | 45.38% | **45.84%** | **64.79%** | 58.81% | **59.30%** |
| * * * |

The RBF self-similarity is the best-performing self-similarity in terms of F-measure (with both tolerances), hence suggesting a better boundary estimation on average than the other similarity functions. The results obtained with the RBF similarity function on the test datasets are presented in [Table 5](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T5).

Table 5

Boundary retrieval performance with the RBF self-similarity, on both test datasets (Full kernel, no penalty function).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| SALAMI – test | 48.52% | 48.65% | 46.68% | 62.76% | 63.09% | 60.51% |
| RWC Pop | 60.72% | 53.61% | 56.01% | 77.68% | 67.62% | 71.09% |
| * * * |

The precision/recall trade-offs depend on the self-similarity matrices, and deserve to be studied to give further information on the quality of the estimated segmentations. The Cosine self-similarity exhibits a higher precision than recall on average, which suggests an under-segmentation, _i.e_. estimating too few boundaries. Conversely, the Autocorrelation self-similarity results in a higher recall than precision, suggesting over-segmentation. The RBF self-similarity performance is more balanced between both metrics.

These conclusions can be confirmed by studying the distribution of the sizes of the estimated segments, as presented in [Figure 9](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F9) on the SALAMI-train dataset. These distributions must be compared with the distribution of segment sizes in the annotations, presented in [Figure 8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F8).

![Distribution of segment sizes, with the full kernel and different self-similarities](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688f7478a2e.png)

Figure 9
Distribution of segment sizes, with the full kernel, according to the self-similarity matrix. Results on the SALAMI-train dataset.

The distribution of segment sizes with the RBF self-similarity is visually the closest one to the distribution of annotations, which we confirm numerically by studying the Kullback-Leibler (KL) divergences between the distribution of the sizes of the estimated segments and of the annotated ones. The KL-divergences are respectively equal to 2.25, 0.85 and 0.35 for the Cosine, Autocorrelation and RBF similarity functions. Again, this suggests that the RBF similarity function is the most suitable.

#### 4.2.3 Block weighting kernels

Secondly, an important parameter in the CBM algorithm is the design of the kernel. We thus compare the full kernel with band kernels, the number of bands varying from 1 to 16. Results on the SALAMI-train dataset, computed on the RBF self-similarity matrices, and focusing on the F-measures, are presented in [Figure 10](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F10). The 7-band kernel stands out as the best-performing kernel, even if performance is close to the 15-band kernel.

![Boundary retrieval performance with different kernels](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688fb68ff8c.png)

Figure 10
Boundary retrieval performance (F-measures only) according to the full and band kernels (with different numbers of bands). Results on the train dataset with RBF self-similarity matrices.

The differences in performance between the different kernels may be explained by [Figure 11](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F11), which presents the distribution of segment sizes according to the number of bands. The 7-band kernel leads to a majority of estimated segments of size 8 (more than 50%, twice as much as in the annotations), which is the most common segment size in the annotation, while the 15-band kernel mostly computes segments of size 16, and the full kernel is well distributed across the different segment sizes. The annotations are mostly composed of segments of size 8, then 4, 12 and 16. Hence, while the 7-band kernel does not accurately represent the annotations, it obtains better boundary retrieval performance than the other ones, indicating that this latter distribution is beneficial to the boundary estimation overall.

![Distribution of estimated segment sizes, according to different kernels, on the train dataset](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688fde1b906.png)

Figure 11
Distribution of estimated segment sizes, according to different kernels, on the train dataset.

As an additional conclusion, the number of bands in the kernel largely influences the distribution of segment sizes, in particular the most frequent segment size. As a general trend, it seems that a kernel with _v_ bands favors segments of size _v +_ 1\. We assume that this behavior stems from the fact that, for a _v_-band kernel and a large segment of size _n > v_, the number of elements equal to 0 is large, but the normalization remains adapted to kernels with _n2_ values. We found in practice that this effect could be dampened by normalizing the score associated with each kernel by the number of nonzero values plus the number of elements in the diagonal instead of the size of the kernel, as (**[Shiu et al., 2006](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B32)**) did, but this resulted in all kernels performing similarly to the full kernel, hence performing worse than the 7-band one.

Finally, as the 7-band kernel is the best-performing one, we fixed this kernel for both test datasets. Results obtained with this kernel are presented in [Table 6](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T6).

Table 6

Boundary retrieval performance with the 7-band kernel, on both test datasets (RBF self-similarity, no penalty function).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| SALAMI – test | 37.24% | 59.80% | 44.33% | 50.38% | 80.52% | 59.88% |
| RWC Pop | 59.41% | 68.19% | 62.82% | 75.53% | 86.56% | 79.81% |
| * * * |

#### 4.2.4 Penalty functions

Finally, the last experiments focus on the penalty functions. In this set of experiments, we compare the target deviation functions, with α ∈ {0.5, 1, 2}, with the modulo 8 function. The CBM algorithm is parametrized with the 7-band kernel, and is applied on the RBF self-similarity matrices. The parameter _λ_, balancing the penalty function, takes values between 11001100 and 210210, with a step of 11001100. This parameter is fitted on the SALAMI-train dataset. Results are presented in [Table 7](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T7).

Table 7

Boundary retrieval performance depending on the penalty function, for the SALAMI-train dataset, with the RBF self-similarity and the 7-band kernel.

|     |     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Penalty function |  | Best _λ_ | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| Without penalty |  | – | 40.26% | 57.38% | 45.81% | 54.26% | **77.67%** | 61.81% |
| * * * |
| Target deviation | αα=12α=12 | 0.01 | 40.38% | 57.36% | 45.88% | 54.37% | 77.57% | 61.84% |
| * * * |
| _α =_ 1 | 0.01 | 40.45% | 56.98% | 45.81% | 54.61% | 77.20% | **61.89%** |
| * * * |
| _α = 2_ | 0.01 | 39.75% | 54.32% | 44.43% | **54.93%** | 75.31% | 61.46% |
| * * * |
| Modulo 8 |  | 0.04 | **41.04%** | **58.34%** | **46.63%** | 54.25% | 77.44% | 61.72% |
| * * * |

The modulo 8 function appears to slightly improve boundary retrieval performance for the metrics with a tolerance of 0 bar, indicating a more accurate estimation, but results with a tolerance of 1 bar are not strongly impacted by the choice of the penalty function. Results are close between the different penalty functions, except for the target deviation with a large _α_, which results in worse performance than the other conditions.

Overall, it seems that the modulo 8 function is the most suitable penalty function to estimate segments accurately. Hence, we use this penalty function for the test results, presented in [Table 8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T8), with parameter _λ =_ 0.04, as optimized on the SALAMI-train dataset.

Table 8

Boundary retrieval performance with the modulo 8 penalty function ( _λ =_ 0.04), on both test datasets (RBF self-similarity, 7-band kernel).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| SALAMI – test | 38.36% | 60.96% | 45.44% | 50.76% | 80.51% | 60.09% |
| RWC Pop | 62.11% | 70.05% | 65.17% | 77.35% | 86.95% | 81.02% |
| * * * |

#### 4.2.5 Experimental conclusions

In light of these results, we finally sum up the situation regarding the choice of settings for the CBM algorithm.

1. _In our context, the RBF self-similarity matrix is the most suitable self-similarity matrix for boundary retrieval_.
2. _In our context, the 7-band kernel is the most suitable kernel for boundary retrieval_.
3. _In our context, the modulo 8 penalty function is the most suitable penalty function for boundary retrieval_.

#### 4.2.6 Metrics with tolerance in absolute time

As mentioned in Section 4.1, standard metrics for boundary retrieval performance consider the tolerance in absolute time ( _e.g_. F0.5s and F3s metrics), while we opted for boundary-aligned metrics in our experiments. Hence, [Table 9](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T9) compares the boundary retrieval performance obtained when the tolerance is defined relatively to the bars and in absolute time, which allows to compare with state-of-the-art algorithms. Boundary retrieval performance is almost equivalent on the RWC Pop dataset, and slightly altered for the metrics with short tolerances on the SALAMI dataset (F0bar and F0.5s). These discrepancies may be explained by the less precise downbeat alignment of annotations in the SALAMI dataset, presented in [Table 1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T1). Overall though, results remain similar, which tends to confirm the hypothesis of Ong and Herrera (2005) that a tolerance of 3 seconds corresponds approximately to a tolerance of 1 bar.

Table 9

Boundary retrieval performance, comparing the F-measures with tolerance expressed barwise and in absolute time.

|     |     |     |     |     |
| --- | --- | --- | --- | --- |
| * * * |
| Dataset | F0bar | F0.5s | F1bar | F3s |
| * * * |
| SALAMI-test | 45.44% | 42.00% | 60.09% | 60.61% |
| * * * |
| RWC Pop | 65.17% | 64.44% | 81.02% | 80.64% |
| * * * |

### 4.3 Comparison with State-of-the-Art Algorithms

We compare the boundary retrieval performance obtained by the Foote-TF (introduced in Section 2.3.3) and the CBM algorithms with state-of-the-art algorithms. The performance of the CBM algorithm is obtained using the hyperparameters learned in Section 4.2.

This work considers seven different algorithms as state-of-the-art, categorized as either unsupervised or supervised algorithms, _i.e_. algorithms that either estimate boundaries without the use of training examples or analyze annotated examples before making predictions: four unsupervised algorithms (**[Foote, 2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**; **[McFee and Ellis, 2014a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B20)**; **[Serrà et al., 2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B31)**; **[McCallum, 2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B19)**) and three supervised algorithms (**[Grill and Schlüter, 2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**; **[Wang et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**; **[Salamon et al., 2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B29)**). We additionally use previous work on the CBM algorithm (**[Marmoret et al., 2022b](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B17)**) as a baseline.

All state-of-the-art algorithms use beat-aligned features, except Grill and Schlüter (**[2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**), who use a fixed hop length and Wang et al. (**[2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**), who use downbeat-aligned features. Results for Foote (**[2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**); McFee and Ellis, (**[2014a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B20)**); Serrà et al. (**[2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B31)**) are computed with the _MSAF_ toolbox (**[Nieto and Bello, 2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B23)**), and realigned on downbeats in post-processing. Results for the CNN (**[Grill and Schlüter, 2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**) are extracted from the 2015 MIREX contest. Results for McCallum (**[2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B19)**); Wang et al. (**[2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**); Salamon et al. (**[2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B29)**) are copied from the respective articles.

[Figures 12](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F12) and [13](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F13) compare the results obtained with the CBM and the Foote-TF algorithms with those of the state-of-the-art algorithms.[10](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n10) In this comparison, the CBM algorithm globally outperforms the other unsupervised segmentation methods, most of the supervised algorithms, and is competitive for the metric F3s with the global (supervised) state-of-the-art (**[Grill and Schlüter, 2015](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B12)**). These results are promising and show the potential of the CBM algorithm, which is performing well despite its relative simplicity. Additionally, results of the CBM algorithm are on par with those of Foote-TF on the SALAMI dataset, showcasing interest for the Barwise TF representation.[11](https://transactions.ismir.net/print/articles/10.5334/tismir.167#n11)

![Boundary retrieval performance (CBM and state-of-the-art), SALAMI dataset](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/6568900363b44.png)

Figure 12
Boundary retrieval performance of the CBM algorithm on the SALAMI dataset, compared to state-of-the-art algorithms. Hatched bars correspond to supervised algorithms. The star \* represents algorithms where the evaluation subset is not exactly the same as ours, thus preventing accurate comparison.

![Boundary retrieval performance (CBM and state-of-the-art), RWC Pop dataset](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65689027afa3b.png)

Figure 13
Boundary retrieval performance of the CBM algorithm on the RWC Pop dataset, compared to state-of-the-art algorithms. Hatched bars correspond to supervised algorithms.

### 4.4 CBM: Bar-Scale _vs_. Beat-Scale

In order to distinguish the impact of barwise-alignment and of the CBM algorithm itself on the segmentation results, we compare results obtained on the Barwise TF matrix, presented above, with results obtained on the “Beatwise TF matrix”, _i.e_. the equivalent of the Barwise TF matrix at the beat-scale. Following the intuition that most bars in Western modern music are composed of 4 beats per bar, the Beatwise TF matrix is sampled with _T =_ 24 samples per beat, _i.e_. 964964. Beats are estimated with the algorithm of Böck et al. (**[2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B4)**), implemented in the _madmom_ toolbox, as in Section 2.3. For fairer comparison, the results at both beatwise and barwise scales are computed without penalty function. Corresponding results are presented in [Tables 10](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T10) and [11](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T11).

Table 10

CBM algorithm, performed on Barwise TF matrix _vs_. Beatwise TF matrix, on the SALAMI-test dataset. For fairer comparison, results at both scales are computed without penalty function.

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| SALAMI | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beatwise (cosine, 63-band kernel) | **35.90%** | 41.61% | 37.36% | **55.75%** | 64.52% | 58.03% |
| Barwise (RBF, 7-band kernel) | 34.49% | **54.56%** | **41.04%** | 50.70% | **80.78%** | **60.51%** |
| * * * |

Table 11

CBM algorithm, performed on Barwise TF matrix _vs_. Beatwise TF matrix, on RWC Pop. For fairer comparison, results at both scales are computed without penalty function.

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| RWC Pop | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beatwise (cosine, 63-band kernel) | 46.22% | 44.38% | 44.57% | 72.54% | 68.85% | 69.51% |
| Barwise (RBF, 7-band kernel) | **59.09%** | **67.13%** | **62.28%** | **75.17%** | **85.90%** | **79.47%** |
| * * * |

Results confirm that barwise-alignment is beneficial for the performance of the CBM algorithm, especially on the RWC Pop dataset, but the CBM algorithm with beat-aligned features obtains similar or better performance than the unsupervised state-of-the-art algorithms (**[Foote, 2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**; **[McFee and Ellis, 2014a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B20)**; **[Serrà et al., 2014](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B31)**; **[McCallum, 2019](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B19)**), and is competitive with the supervised algorithm of Wang et al. (**[2021](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B36)**) on both datasets for the metric F3s.

## 5\. Conclusions

This article presented the CBM algorithm for performing Music Structure Analysis on audio signals, where boundaries between musical sections are computed by maximizing the homogeneity of each segment composing the segmentation, using dynamic programming under a penalty function. Moreover, barwise processing of music is shown to increase segmentation performance, using the Barwise TF matrix. This work has also investigated several metrics to represent similarities between pairs of bars in a song. While the CBM algorithm has room for improvement, it achieves a level of performance which is competitive to the state-of-the-art, and therefore appears as a meaningful approach to investigate a variety of music representations without needing large collections of training data.

The design of the kernel clearly impacts boundary retrieval performance. Hence, future work could focus on studying alternative types of kernels. The kernel values could depend on the particular song or dataset considered, or follow particular statistical distributions. Of particular interest could be the learning of such kernels instead of an (empirical) definition. These latter comments are also valid for the penalty functions, whose values were set quite empirically, and which would benefit from deeper investigation. The number of bands in the weighting kernels seems to enforce particular segment sizes. This effect can be mitigated with normalization, or, conversely, further exploited, for instance by using different kernels concurrently, each one accounting for a different level of structure, hence studying segmentation hierarchically.

Weighting kernels presented in this article focus on the homogeneity of each segment, but other kernels could be considered in order to account for repetition in the song. In fact, the proposed framework is highly customizable with respect to weighting kernels, and could be adapted to the expected shape of segments. In particular, we expect that bridging this work with previous work (**[Foote, 2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**) could further enhance performance.

## 6\. Reproducibility

All the code used in this article is contained in the open-source toolbox (**[Marmoret et al., 2022a](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B15)**), along with experimental Notebooks used to compute the experimental results.8

## A Algorithm, in details

The detailed algorithm, in pseudo-code, is presented hereafter.

Practically, the advantage of the algorithm is to be able to store in memory both the optimal antecedent for each bar and the scores of the optimal segmentation up to each bar when they are computed for the first time, respectively denoted as the arrays _A\*_ and _U_ in Algorithm 1.

|     |
| --- |
| * * * |
| **Algorithm 1** CBM algorithm, computing the optimal segmentation given a score function _U_(). |
| * * * |
| **Input:** Bars { _bk_ ∈ ⟦1 _, B_⟧}, score function _u_<br>**Output:** Optimal segmentation _Z_\\* = { _ζi_} |
| ![](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65689070b0012.png) |
| * * * |

## Notes

01. [www.music-ir.org/mirex/wiki/2016:Audio\_Downbeat\_Estimation\_Results](https://www.music-ir.org/mirex/wiki/2016:Audio_Downbeat_Estimation_Results). [Jump to footnote location n1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn1)

02. In this experiment, the Barwise TF matrix is computed on the same features as in the implementation of the algorithm of Foote (**[2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**) in _MSAF_ ( _i.e_. chroma features). [Jump to footnote location n2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn2)

03. As the song contains _B_ bars, _B_ \+ 1 represents the end of the last bar, _i.e_. the last downbeat of the song. [Jump to footnote location n3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn3)

04. As each set of boundaries must contain the first and last downbeats of the song, at most 2 _B_–1 sets of boundaries can be obtained. [Jump to footnote location n4](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn4)

05. In details, both Jensen (**[2006](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B14)**) and Sargent et al. (**[2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B30)**) introduced the optimal segmentation as the minimum of a cost function, when it is rather defined here as a maximum. It actually depends on the way of conceiving the score function _u_, and, in particular, by defining a cost function equal to the inverse of the score function _u_, both problems are equivalent. [Jump to footnote location n5](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn5)

06. Note that 8 bars containing 4 beats each leads to 32 beats. 4 beats per bar is a frequent value for Western Pop music. [Jump to footnote location n6](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn6)

07. [jan-schlueter.de/pubs/2014\_ismir/](https://jan-schlueter.de/pubs/2014_ismir/). [Jump to footnote location n7](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn7)

08. [https://gitlab.imt-atlantique.fr/a23marmo/autosimilarity\_segmentation/-/tree/TISMIR](https://gitlab.imt-atlantique.fr/a23marmo/autosimilarity_segmentation/-/tree/TISMIR). [Jump to footnote location n8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn8)

09. There is a slight difference in the number of songs in the dataset due to some songs being missing in our version of the SALAMI dataset. [Jump to footnote location n9](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn9)

10. A careful reader will notice that results of Foote (**[2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**) in [Figures 12](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F12) and [13](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F13) are not exactly the same as those obtained in [Tables 2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T3). We explain these discrepancies by the use of different beatwise estimation algorithms: the _madmom_ toolbox for [Figures 12](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F12) and [13](https://transactions.ismir.net/print/articles/10.5334/tismir.167#F13), and the original implementation in the _MSAF_ toolbox for [Tables 2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#T3). [Jump to footnote location n10](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn10)

11. We recall here that the Barwise TF matrix of the Foote-TF algorithm uses the parameters of Foote (**[2000](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B9)**), _i.e_. Chromagrams and Cosine self-similarity matrix. Still, Foote’s algorithm implementation in Nieto and Bello (**[2016](https://transactions.ismir.net/print/articles/10.5334/tismir.167#B23)**) also uses pre-processing steps which benefit the algorithm, and could benefit the CBM algorithm too. Studying these types of bridges between both algorithms is left to future work. [Jump to footnote location n11](https://transactions.ismir.net/print/articles/10.5334/tismir.167#xrn11)


## Funding Information

This work is partly supported by ANR JCJC project LoRAiA (ANR-20-CE23-0010).

## Competing Interests

AM has worked with both Simon Leglaive and Nancy Bertin as part of this work.

JC is partly funded by ANR JCJC project LoRAiA ANR-20-CE23-0010.

FB is a member of the ISCA Advisory Council (IAC), and Editor-in-Chief of the Journal "Speech Communication".

## References

  - Bellman, R. (1952). On the theory of dynamic programming. _Proceedings of the National Academy of Sciences_, 38(8):716–719. DOI: [https://doi.org/10.1073/pnas.38.8.716](https://doi.org/10.1073/pnas.38.8.716) [Jump to citation B1](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B1)

  - Bengio, Y., Courville, A., and Vincent, P. (2013). Representation learning: A review and new perspectives. _IEEE Transactions on Pattern Analysis and Machine Intelligence_, 35(8):1798–1828. DOI: [https://doi.org/10.1109/TPAMI.2013.50](https://doi.org/10.1109/TPAMI.2013.50) [Jump to citation B2](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B2)

  - Böck, S. and Davies, M. E. (2020). Deconstruct, analyse, reconstruct: How to improve tempo, beat, and downbeat estimation. In International Society for Music Information Retrieval Conference (ISMIR), pages 574–582. [Jump to citation B3](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B3)

  - Böck, S., Davies, M. E., and Knees, P. (2019). Multitask learning of tempo and beat: Learning one to improve the other. In International Society for Music Information Retrieval Conference (ISMIR), pages 486–493. [Jump to citation B4](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B4)

  - Böck, S., Korzeniowski, F., Schlüter, J., Krebs, F., and Widmer, G. (2016a). Madmom: A new Python audio and music signal processing library. In Proceedings of the 24th ACM International Conference on Multimedia, pages 1174–1178. DOI: [https://doi.org/10.1145/2964284.2973795](https://doi.org/10.1145/2964284.2973795) [Jump to citation B5](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B5)

  - Böck, S., Krebs, F., and Widmer, G. (2016b). Joint beat and downbeat tracking with recurrent neural networks. In International Society for Music Information Retrieval Conference (ISMIR), pages 255–261. [Jump to citation B6](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B6)

  - Cormen, T. H., Leiserson, C. E., Rivest, R. L., and Stein, C. (2009). _Introduction to Algorithms_. MIT press, 3rd edition. [Jump to citation B7](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B7)

  - de Berardinis, J., Vamvakaris, M., Cangelosi, A., and Coutinho, E. (2020). Unveiling the hierarchical structure of music by multi-resolution community detection. _Transactions of the International Society for Music Information Retrieval_, 3(1):82–97. DOI: [https://doi.org/10.5334/tismir.41](https://doi.org/10.5334/tismir.41) [Jump to citation B8](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B8)

  - Foote, J. (2000). Automatic audio segmentation using a measure of audio novelty. In _IEEE International Conference on Multimedia and Expo_, pages 452–455. DOI: [https://doi.org/10.1109/ICME.2000.869637](https://doi.org/10.1109/ICME.2000.869637) [Jump to citation B9](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B9)

  - Fuentes, M., McFee, B., Crayencour, H. C., Essid, S., and Bello, J. P. (2019). A music structure informed downbeat tracking system using skip-chain conditional random fields and deep learning. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 481–485. DOI: [https://doi.org/10.1109/ICASSP.2019.8682870](https://doi.org/10.1109/ICASSP.2019.8682870) [Jump to citation B10](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B10)

  - Goto, M., Hashiguchi, H., Nishimura, T., and Oka, R. (2002). RWC Music Database: Popular, Classical and Jazz Music Databases. In International Conference on Music Information Retrieval (ISMIR), pages 287–288. [Jump to citation B11](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B11)

  - Grill, T. and Schlüter, J. (2015). Music boundary detection using neural networks on combined features and two-level annotations. In International Society for Music Information Retrieval Conference (ISMIR), pages 531–537. DOI: [https://doi.org/10.1109/EUSIPCO.2015.7362593](https://doi.org/10.1109/EUSIPCO.2015.7362593) [Jump to citation B12](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B12)

  - Hung, Y.-N., Wang, J.-C., Song, X., Lu, W.-T., and Won, M. (2022). Modeling beats and downbeats with a time-frequency transformer. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 401–405. DOI: [https://doi.org/10.1109/ICASSP43922.2022.9747048](https://doi.org/10.1109/ICASSP43922.2022.9747048) [Jump to citation B13](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B13)

  - Jensen, K. (2006). Multiple scale music segmentation using rhythm, timbre, and harmony. _EURASIP Journal on Advances in Signal Processing_, 2007:1–11. DOI: [https://doi.org/10.1155/2007/73205](https://doi.org/10.1155/2007/73205) [Jump to citation B14](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B14)

  - Marmoret, A., Cohen, J., and Bimbot, F. (2022a). as\_seg: Module for computing and segmenting autosimilarity matrices. [https://gitlab.inria.fr/amarmore/autosimilarity\_segmentation](https://gitlab.inria.fr/amarmore/autosimilarity_segmentation). [Jump to citation B15](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B15)

  - Marmoret, A., Cohen, J. E., Bertin, N., and Bimbot, F. (2020). Uncovering audio patterns in music with nonnegative Tucker decomposition for structural segmentation. In International Society for Music Information Retrieval Conference (ISMIR), pages 788–794. [Jump to citation B16](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B16)

  - Marmoret, A., Cohen, J. E., and Bimbot, F. (2022b). Barwise compression schemes for audio-based music structure analysis. In 19th Sound and Music Computing Conference (SMC 2022). [Jump to citation B17](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B17)

  - Mauch, M., Noland, K. C., and Dixon, S. (2009). Using musical structure to enhance automatic chord transcription. In International Society for Music Information Retrieval Conference (ISMIR), pages 231–236. [Jump to citation B18](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B18)

  - McCallum, M. C. (2019). Unsupervised learning of deep features for music segmentation. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 346–350. DOI: [https://doi.org/10.1109/ICASSP.2019.8683407](https://doi.org/10.1109/ICASSP.2019.8683407) [Jump to citation B19](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B19)

  - McFee, B. and Ellis, D. (2014a). Analyzing song structure with spectral clustering. In International Society for Music Information Retrieval Conference (ISMIR), pages 405–410. [Jump to citation B20](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B20)

  - McFee, B. and Ellis, D. P. (2014b). Learning to segment songs with ordinal linear discriminant analysis. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 5197–5201. DOI: [https://doi.org/10.1109/ICASSP.2014.6854594](https://doi.org/10.1109/ICASSP.2014.6854594) [Jump to citation B21](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B21)

  - McFee, B., Nieto, O., Farbood, M. M., and Bello, J. P. (2017). Evaluating hierarchical structure in music annotations. _Frontiers in Psychology_, 8: 1337. DOI: [https://doi.org/10.3389/fpsyg.2017.01337](https://doi.org/10.3389/fpsyg.2017.01337) [Jump to citation B22](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B22)

  - Nieto, O. and Bello, J. P. (2016). Systematic exploration of computational music structure research. In International Society for Music Information Retrieval Conference (ISMIR), pages 547–553. [Jump to citation B23](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B23)

  - Nieto, O., Mysore, G. J., Wang, C.-I., Smith, J. B., Schluter, J., Grill, T., and McFee, B. (2020). Audiobased music structure analysis: Current trends, open challenges, and applications. _Transactions of the International Society for Music Information Retrieval_, 3(1). DOI: [https://doi.org/10.5334/tismir.78](https://doi.org/10.5334/tismir.78) [Jump to citation B24](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B24)

  - Ong, B. S. and Herrera, P. (2005). Semantic segmentation of music audio. In Proceedings of the International Computer Music Conference, page 61. [Jump to citation B25](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B25)

  - Oyama, T., Ishizuka, R., and Yoshii, K. (2021). Phaseaware joint beat and downbeat estimation based on periodicity of metrical structure. In International Society for Music Information Retrieval Conference (ISMIR), pages 493–499. [Jump to citation B26](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B26)

  - Paulus, J., Müller, M., and Klapuri, A. (2010). State of the art report: Audio-based music structure analysis. In International Society for Music Information Retrieval Conference (ISMIR), pages 625–636. [Jump to citation B27](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B27)

  - Raffel, C., McFee, B., Humphrey, E. J., Salamon, J., Nieto, O., Liang, D., and Ellis, D. P. W. (2014). mir\_eval: A transparent implementation of common MIR metrics. In International Society for Music Information Retrieval Conference (ISMIR), pages 367–372. [Jump to citation B28](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B28)

  - Salamon, J., Nieto, O., and Bryan, N. J. (2021). Deep embeddings and section fusion improve music segmentation. _IEEE Signal Processing Letters_, 24(3):279–283. DOI: [https://doi.org/10.1109/LSP.2017.2657381](https://doi.org/10.1109/LSP.2017.2657381) [Jump to citation B29](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B29)

  - Sargent, G., Bimbot, F., and Vincent, E. (2016). Estimating the structural segmentation of popular music pieces under regularity constraints. _IEEE/ACM Transactions on Audio, Speech, and Language Processing_, 25(2):344–358. DOI: [https://doi.org/10.1109/TASLP.2016.2635031](https://doi.org/10.1109/TASLP.2016.2635031) [Jump to citation B30](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B30)

  - Serrà, J., Müller, M., Grosche, P., and Arcos, J. L. (2014). Unsupervised music structure annotation by time series structure features and segment similarity. _IEEE Transactions on Multimedia_, 16(5):1229–1240. DOI: [https://doi.org/10.1109/TMM.2014.2310701](https://doi.org/10.1109/TMM.2014.2310701) [Jump to citation B31](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B31)

  - Shiu, Y., Jeong, H., and Kuo, C.-C. J. (2006). Similarity matrix processing for music structure analysis. In _Proceedings of the 1st ACM Workshop on Audio and Music Computing Multimedia_, pages 69–76. DOI: [https://doi.org/10.1145/1178723.1178734](https://doi.org/10.1145/1178723.1178734) [Jump to citation B32](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B32)

  - Smith, J. B., Burgoyne, J. A., Fujinaga, I., De Roure, D., and Downie, J. S. (2011). Design and creation of a large-scale database of structural annotations. In International Society for Music Information Retrieval Conference (ISMIR), pages 555–560. [Jump to citation B33](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B33)

  - Turnbull, D., Lanckriet, G. R., Pampalk, E., and Goto, M. (2007). A supervised approach for detecting boundaries in music using difference features and boosting. In International Conference on Music Information Retrieval (ISMIR), pages 51–54. [Jump to citation B34](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B34)

  - Ullrich, K., Schluter, J., and Grill, T. (2014). Boundary detection in music structure analysis using convolutional neural networks. In International Society for Music Information Retrieval Conference (ISMIR), pages 417–422. [Jump to citation B35](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B35)

  - Wang, J.-C., Smith, J. B., Lu, W.-T., and Song, X. (2021). Supervised metric learning for music structure features. In International Society for Music Information Retrieval Conference (ISMIR), pages 730–737. [Jump to citation B36](https://transactions.ismir.net/print/articles/10.5334/tismir.167#main-text-B36)


- Alt. Display


# Barwise Music Structure Analysis with the Correlation Block-Matching Segmentation Algorithm

## RESEARCH ARTICLE

Authors

- Axel Marmoret [View Axel Marmoret on ORCID](https://orcid.org/0000-0001-6928-7490 "View Axel Marmoret on ORCID") [Email Axel Marmoret](mailto:axel.marmoret@imt-atlantique.fr "Email Axel Marmoret")
- Jérémy E. Cohen [View Jérémy E. Cohen on ORCID](https://orcid.org/0000-0001-8319-8566 "View Jérémy E. Cohen on ORCID")
- Frédéric Bimbot

## Abstract

Music Structure Analysis (MSA) is a Music Information Retrieval task consisting of representing a song in a simplified, organized manner by breaking it down into sections typically corresponding to “chorus”, “verse”, “solo”, etc. In this work, we extend an MSA algorithm called the Correlation Block-Matching (CBM) algorithm introduced by (Marmoret et al., 2020, 2022b). The CBM algorithm is a dynamic programming algorithm that segments self-similarity matrices, which are a standard description used in MSA and in numerous other applications. In this work, self-similarity matrices are computed from the feature representation of an audio signal and time is sampled at the bar-scale. This study examines three different standard similarity functions for the computation of self-similarity matrices. Results show that, in optimal conditions, the proposed algorithm achieves a level of performance which is competitive with supervised state-of-the-art methods while only requiring knowledge of bar positions. In addition, the algorithm is made open-source and is highly customizable.

Keywords:

- [Music Structure Analysis](https://transactions.ismir.net/en/search?q=Music%20Structure%20Analysis)
- [Audio Signals](https://transactions.ismir.net/en/search?q=Audio%20Signals)
- [Barwise Music Processing](https://transactions.ismir.net/en/search?q=Barwise%20Music%20Processing)
- [Self-Similarity Matrix Segmentation](https://transactions.ismir.net/en/search?q=Self-Similarity%20Matrix%20Segmentation)

Year: 2023

[Volume: 6 Issue: 1](https://transactions.ismir.net/en/6/volume/6/issue/1)

Page/Article: 167–185

[DOI: 10.5334/tismir.167](https://doi.org/10.5334/tismir.167)

Submitted on Mar 30, 2023

Accepted on Nov 2, 2023

Published on Nov 30, 2023

Peer Reviewed

[CC Attribution 4.0](https://creativecommons.org/licenses/by/4.0)

## Funding

- [Agence Nationale de la Recherche](https://search.crossref.org/search/funders?id=501100001665&from_ui=yes) Grant number: ANR JCJC project LoRAiA ANR-20-CE23-0010.

5,990

Views

614

Downloads

3

Citations

Loading...

Loading...

Loading...

## 1\. Introduction

Citing Paulus et al. (**[2010](https://transactions.ismir.net/articles/10.5334/tismir.167#B27)**), “\[…\] it is the structure, or the relationships between the sound events that create musical meaning”. In that sense, researchers in MIR developed the Music Structure Analysis (MSA) task, which focuses on the retrieval of the _structure_ in a song. Music structure is ill-defined, but is generally viewed as a hierarchical description, from the level of notes to the level of the song itself (**[McFee et al., 2017](https://transactions.ismir.net/articles/10.5334/tismir.167#B22)**; **[Nieto et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B24)**). A tentative definition is that structure is _a simplified representation of the organization of the song_.

In that sense, motifs which arise from the organization of notes are a first level of structure. These motifs create patterns, progressions and phrases. In general, the highest level of structure defines musical sections, corresponding to “chorus”, “verse” and “solo”, which is a macroscopic description of music (**[Sargent et al., 2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**). Some work focuses on estimating structure in its hierarchical nature ( _e.g_. **[McFee and Ellis, 2014a](https://transactions.ismir.net/articles/10.5334/tismir.167#B20)**, **[b](https://transactions.ismir.net/articles/10.5334/tismir.167#B21)**; **[de Berardinis et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B8)**; **[Salamon et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B29)**), but this work focuses on a “flat” level of segmentation, _i.e_. a macroscopic level, corresponding to musical sections. Facing the high diversity of music, and the many ways structure can be designed, we restrict this work to the study of Western modern (and in particular Western Popular) music. In particular, this work relies on both the RWC Pop (**[Goto et al., 2002](https://transactions.ismir.net/articles/10.5334/tismir.167#B11)**) and the SALAMI (**[Smith et al., 2011](https://transactions.ismir.net/articles/10.5334/tismir.167#B33)**) datasets, which are open-source and standard datasets in MSA.

MSA is subdivided into two subtasks, not necessarily mutually exclusive: the **boundary retrieval** task and the **segment labelling** task. The boundary retrieval task consists in estimating the boundaries between different sections, hence partitioning music into several non-overlapping segments, covering the entire song. The segment labelling task consists in grouping similar segments with the same label, typically letters such as ‘A’, ‘B’, ‘C’, etc. In this article, only the boundary retrieval task is considered. A schematic example of musical structure is presented in [Figure 1](https://transactions.ismir.net/articles/10.5334/tismir.167#F1).

![A schematic example of musical structure](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688d94c3a6d.png)

Figure 1
A schematic example of musical structure.

### 1.1 Related work

Algorithms aimed at solving MSA are designed according to one or several criteria among the following: **homogeneity, novelty, repetition** and **regularity** (**[Nieto et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B24)**). The homogeneity criterion assumes that a section consists of similar musical elements (notes, chords, tonality, timbre, …). Novelty is the counterpart of homogeneity: this criterion considers that boundaries are located primarily between consecutive musical elements that are highly dissimilar. A high novelty is salient between two distinct homogeneous zones (“break” of homogeneity), and conversely, homogeneity is evaluated within successive dissimilar portions in the song. The third criterion, repetition, relies on a global approach to the song. The rationale is that a motif ( _e.g_. a melodic line) may be time-varying (and thus heterogeneous), but can define a segment if it is repeated across the song (for example, a chorus). The repetition criterion may also be used to partition long segments into smaller repeated segments. Finally, the regularity criterion assumes that, within a song (and even within a musical genre), segments should be of comparable size.

Many MSA algorithms make use of matrices representing the similarity and dissimilarity in music, sometimes referred to as “self-distance matrices” (**[Paulus et al., 2010](https://transactions.ismir.net/articles/10.5334/tismir.167#B27)**), “self-similarity matrices” (**[Nieto et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B24)**), “recurrence matrices” or “pair-wise frame similarities” (**[McFee and Ellis, 2014a](https://transactions.ismir.net/articles/10.5334/tismir.167#B20)**). These representations differ in their details, but share the same conceptual idea of computing some form of similarity (or, conversely, some form of distance) between the different frames of music, and representing it in a square matrix (its size being the number of frames). In this work, we will use the term “self-similarity matrix”.

As a particular example, the novelty kernel (**[Foote, 2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**), which may be some of the earliest work on audio MSA, estimates boundaries as points of high dissimilarity between the recent past and the near future, by applying a square kernel matrix on the diagonal of the self-similarity matrix. This kernel works ideally when the recent past and the near future are homogenous in their respective neighborhoods, but very dissimilar with each other. In practice, this kernel is convolved with the self-similarity matrix of the song, centered on the diagonal, which gives a “novelty” value for each temporal sample of the song, finally post-processed into boundaries with a thresholding operation.

While this technique is rather simple, it is still used as a standard segmentation tool in recent work ( _e.g_. **[McCallum, 2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B19)**; **[Wang et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**) focusing on improving the boundary retrieval performance by enhancing the self-similarity matrix. In particular, both of these works belong to the domain of representation learning (**[Bengio et al., 2013](https://transactions.ismir.net/articles/10.5334/tismir.167#B2)**), consisting of designing machine learning algorithms to learn relevant representations instead of focusing on solving a particular task. In that context, using prior knowledge, both McCallum (**[2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B19)**) and Wang et al. (**[2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**) design neural network architectures and optimization schemes with the objective to obtain enhanced (nonlinear) similarity functions, more prone to highlight the structure in the self-similarity matrices.

Notably, McCallum (**[2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B19)**) develops an unsupervised learning scheme where the prior knowledge enforced in the representation is based on the proximity of samples: the closer the frames in the song, the more probable they belong to the same segment. In the same spirit, Wang et al. (**[2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**) develop a supervised learning scheme: the neural network learns representations where segments annotated with the same label are close, and segments annotated differently are far apart. The rationale for both methods is to learn a similarity function which is not only representing the feature-wise correspondence of two music frames, but can also discover frequent patterns in the learning samples.

McFee and Ellis (**[2014a](https://transactions.ismir.net/articles/10.5334/tismir.167#B20)**) propose an algorithm based on spectral clustering, aiming at interpreting the repetitive patterns in a song as principally connected vertices in a graph. The structure is then obtained by studying the eigenvectors of the Laplacian of this graph, forming cluster classes for segmentation. This technique is amongst the best-performing unsupervised techniques nowadays, and was improved by recent work by Salamon et al. (**[2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B29)**), which replaces or enhances the acoustic features on which spectral clustering is applied with nonlinear embeddings, learned by means of a neural network.

Serrà et al. (**[2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B31)**) develop “Structural Features”, which, by design, encode both repetitive and homogeneous parts. The rationale of these features is to compute the similarity between bags of instances, composed of several consecutive frames. In that sense, the similarity encodes the repetition of any sequence, which can be stationary (homogeneity) or varying (repetition). Boundaries are obtained as points of high novelty between consecutive structural features.

Finally, Grill and Schlüter (**[2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**) develop a Convolutional Neural Network (CNN) which outputs estimated boundaries. This CNN is one of the few techniques which does not compute a self-similarity matrix to later post-process it into boundaries, but it still uses self-similarities as input. The network is supervised on two-level annotations, on the SALAMI dataset (**[Smith et al., 2011](https://transactions.ismir.net/articles/10.5334/tismir.167#B33)**), and, according to the authors, using these two levels of annotations is beneficial to the performance.

While many algorithms are devoted to the task of boundary retrieval (see for instance literature reviews from Paulus et al. (**[2010](https://transactions.ismir.net/articles/10.5334/tismir.167#B27)**) and from Nieto et al. (**[2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B24)**)), research is still conducted towards more effective estimation algorithms. As presented above, in the past decade, research has mainly shifted from unsupervised to supervised algorithms, _i.e_. from low-informed estimation algorithms, generally designed with strong hypotheses, to algorithms which take advantage of (generally huge) annotated databases to learn mappings between the musical features and annotated structural elements. While this shift has resulted in more effective algorithms, it has the disadvantages of requiring large training datasets, and reproducing potential bias in relation to the annotations, known to be prone to high subjectivity and ambiguity (**[Nieto et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B24)**).

### 1.2 Contributions

In order to improve unsupervised algorithms, we propose in this article a novel approach based on the Correlation “Block-Matching” (CBM) algorithm. This algorithm was briefly introduced in previous work (**[Marmoret et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**) and is worth a more detailed presentation, which is one of the objectives of this work. Firstly, in line with the findings in (**[Marmoret et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**), we conjecture that the bar-scale is the most appropriate temporal scale from which to infer structure in Western modern music, and we present a framework which inherently processes music at this temporal scale. To the best of our knowledge, only a few works used such a hypothesis ( _e.g_. **[Wang et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**; **[Marmoret et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**). This hypothesis is supported by experiments which compare segmentation performance when aligning state-of-the-art algorithms and the CBM algorithm on either the beat or the bar-scale. We show a consistent advantage for the bar-scale alignment approach.

The CBM algorithm estimates the musical structure based on the principles introduced in the work of Jensen (**[2006](https://transactions.ismir.net/articles/10.5334/tismir.167#B14)**), later extended by Sargent et al. (**[2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**). In a nutshell, the CBM algorithm is based on the definition of a score function (further denoted as _u_) applied to segments, with the overall segmentation of the song resulting in the maximum total score of the set of segments. This defines an optimization problem, which can be solved by dynamic programming.

The novelty of the CBM algorithm lies in its ability to extend previous work by incorporating new hypotheses regarding the design of the score function _u_. As a consequence, the algorithm is highly customizable and can be tailored to specific hypotheses and applications, which is a potential area for future research. We also present a study of different similarity functions to account for the similarity between musical features, and notably the Radial Basis function, which, to the best of our knowledge, was never previously used for MSA. Finally, we present experimental results which appear competitive with the most effective algorithm known to date (**[Grill and Schlüter, 2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**).

The CBM algorithm is unsupervised in the sense that the segment boundaries are estimated as solutions of an optimization problem which does not depend explicitly on annotated examples. Nonetheless, in order to accurately tune internal hyperparameters, the following experiments are carried out by separating data between a “train” and a “test” dataset. In addition, we acknowledge that we use a learning-based toolbox for the bar estimation, but this toolbox is independent from our work. In that sense, although we label this algorithm as “unsupervised”, it could also arguably be qualified as “weakly-” or “semi-” supervised.

This article is organized as follows: Section 2 presents in more detail the hypotheses and framework to process music in a barwise setting, Section 3 presents the CBM algorithm and Section 4 presents an evaluation of the CBM algorithm on the boundary retrieval task, along with a comparison with state-of-the-art algorithms.

## 2\. Barwise Music Analysis

In most work in MSA (**[Nieto et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B24)**), the signal of a song is represented as time-sampled features, related to some extent to the frequency content of the song’s signal. In previous work on MSA, features have been either computed with a fixed hop length, typically between 0.1s and 1s according to Paulus et al. (**[2010](https://transactions.ismir.net/articles/10.5334/tismir.167#B27)**), or (in more recent work), aligned on beats (**[McCallum, 2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B19)**; **[Wang et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**; **[Salamon et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B29)**). Beat alignment is musically-relevant because it aligns the features and the estimations with respect to a time segmentation consistent with music performance. In this work, we hypothesize that the bar-scale is more relevant than the beat-scale to study MSA in Western modern music.

Bars seem well suited to express patterns and sections in Western modern music. Indeed, in Western musical notation, musical note lengths are expressed relatively to beats, and beats are combined to form bars. Bars finally segment the musical scores (with vertical lines), and similarities occur generally across different bars (which is particularly visible by the use of repeat bars, or symbols as “Dal Segno”, “Da Capo”, etc). In addition, the intuition that musical sections are synchronized on downbeats is experimentally confirmed by Mauch et al. (**[2009](https://transactions.ismir.net/articles/10.5334/tismir.167#B18)**) and Fuentes et al. (**[2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B10)**), where the use of structural information improves the estimation of downbeats. Experiments supporting this hypothesis are presented in Section 2.3.

The direct drawback of barwise alignment is the need for a powerful tool to estimate bar boundaries. In this work, we use the _madmom_ toolbox (**[Böck et al., 2016a](https://transactions.ismir.net/articles/10.5334/tismir.167#B5)**), which uses a neural network to perform bar estimation (**[Böck et al., 2016b](https://transactions.ismir.net/articles/10.5334/tismir.167#B6)**). In the 2016 MIREX contest,[1](https://transactions.ismir.net/articles/10.5334/tismir.167#n1) which was the last edition of the contest comparing downbeat estimation algorithms, this neural network obtained the best performance, and can hence be considered as one of the state-of-the-art algorithms for the task. Even if some algorithms obtained better performance since ( _e.g_. **[Böck and Davies, 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B3)**; **[Oyama et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B26)**; **[Hung et al., 2022](https://transactions.ismir.net/articles/10.5334/tismir.167#B13)**), we consider that the _madmom_ toolbox achieves a satisfactory level of performance for our intended application.

### 2.1 Barwise TF Matrix

In this work, we represent music as barwise spectrograms, and more particularly as a **Barwise TF matrix**, following Marmoret et al. (**[2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**). The Barwise TF matrix consists of a matrix of size _B × TF_, _B_ being the number of bars in the song ( _i.e_. a dimension accounting for the bar-scale), and _TF_ the vectorization of both time (at bar-scale) and feature dimensions (representing the frequency to some extent) into a unique Time-Frequency dimension. The number of time frames per bar is fixed to _T =_ 96, as in Marmoret et al. (**[2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**). Following the work of Grill and Schlüter (**[2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**), the signal is represented in log mel features, _i.e_. the logarithm of mel coefficients, expressed with _F =_ 80 mel coefficients, but any other feature representation could be used instead. The rationale for using log mel spectrograms is that they lead to high segmentation performance (**[Grill and Schlüter, 2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**; **[Nieto et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B24)**) while constituting a compact spectral representation, suited for music analysis.

### 2.2 Barwise Self-Similarity Matrix

As stated in Section 1.1, a common representation in MSA is the self-similarity matrix, representing the similarities at the scale of the song. An idealized self-similarity matrix, extracted from Paulus et al. (**[2010](https://transactions.ismir.net/articles/10.5334/tismir.167#B27)**), is presented in [Figure 2](https://transactions.ismir.net/articles/10.5334/tismir.167#F2). Similar passages are identified by two typical shapes: **blocks** and **stripes**. A block is a square (or a rectangle) in the self-similarity matrix, representing a zone of high inner-similarity, _i.e_. several consecutive frames which are highly similar, hence corresponding to the homogeneity criterion. A stripe is a line parallel to the main diagonal representing a repetition of the content, _i.e_. a pattern of several frames repeated in the same order, hence corresponding to the repetition criterion. As a general trend, the segmentation algorithms using self-similarity matrices are designed so as to retrieve segments based on blocks and stripes.

![An idealized self-similarity matrix, extracted from Paulus et al. (2010)](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688dbd29510.png)

Figure 2
An idealized self-similarity matrix, extracted from Paulus et al. (**[2010](https://transactions.ismir.net/articles/10.5334/tismir.167#B27)**).

Given a Barwise TF matrix X∈ℝB×TFX∈RB×TF, the self-similarity matrix of _X_ is defined as A(X)∈ℝB×BA(X)∈RB×B where each coefficient ( _i, j_) represents the similarity between vectors Xi,Xj∈ℝTFXi,Xj∈RTF. Self-similarity matrices are computed from the Barwise TF representation of the song, therefore, each coefficient in the self-similarity matrix represents the feature-wise similarity for a pair of bars.

The similarity between two vectors is subject to a similarity function (the dot product for instance), and, as a consequence, different self-similarity matrices can be constructed. The main diagonal in a self-similarity matrix represents the self-similarity of each vector, and is in general (and in this work in particular) normalized to one. This work studies three different similarity functions, namely the Cosine, Autocorrelation and RBF similarity functions. The latter two represent novel contributions compared to our previous work (**[Marmoret et al., 2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**).

#### 2.2.1 Cosine self-similarity matrix

The Cosine similarity function computes the normalized dot product between two vectors, and leads to the Cosine self-similarity matrix, denoted as _Acos_( _X_). Practically, denoting as X˜X~ the row-wise _l_ 2-normalized version of _X_ ( _i.e_. the matrix _X_ where each row has been divided by its _l_ 2-norm), the Cosine self-similarity matrix is defined as Acos(X)=X˜X˜⊺Acos(X)=X~X~T, or, elementwise, for 1 ≤ _i, j_ ≤ _B_:

(1)

Acos(X)ij=Xi,Xj∥Xi∥2∥Xj∥2=∑k=1TFX˜ikX˜jk.

Acos(X)ij=⟨Xi,Xj⟩∥Xi∥2∥Xj∥2=∑k=1TFX~ikX~jk.

#### 2.2.2 Autocorrelation self-similarity matrix

The Autocorrelation similarity function is defined for 2 bars _Xi_ and _Xj_ as corr(Xi,Xj)=(Xi−x¯)(Xj−x¯)⊺corr(Xi,Xj)=(Xi−x¯)(Xj−x¯)T, denoting as x¯∈ℝTFx¯∈RTF the mean of all bars in the song.

The barwise Autocorrelation similarity function yields the Autocorrelation self-similarity matrix _A_ corr( _X_) as:

(2)

Acorr(X)ij=Xi−x¯,Xj−x¯∥Xi−x¯∥2∥Xj−x¯∥2.

Acorr(X)ij=⟨Xi−x¯,Xj−x¯⟩∥Xi−x¯∥2∥Xj−x¯∥2.

In other words, the Autocorrelation matrix is exactly the Cosine self-similarity matrix of the centered matrix X−1B⊺x¯,i.e.Acorr(X)=Acos(X−1B⊺x¯)𝟙𝟙X−1BTx¯,i.e.Acorr(X)=Acos(X−1BTx¯).

#### 2.2.3 RBF self-similarity matrix

Kernel functions are symmetric positive definite or semi-definite functions. In machine learning, kernel functions are generally used to represent data in a high-dimensional space (sometimes infinite), enabling a nonlinear processing of data with linear methods ( _e.g_. nonlinear classification with Support Vector Machines, SVM).

The Radial Basis Function (RBF) kernel is a kernel function defined as γγRBF(Xi,Xj)=exp(−γ∥Xi−Xj∥22),γRBF(Xi,Xj)=exp⁡(−γ∥Xi−Xj∥22),γ being a user-defined parameter. The RBF can be used as a similarity function between two bars _Xi_ and _Xj_, hence defining the RBF self-similarity matrix _A_ RBF( _X_) as:

(3)

γARBF(X)ij=RBF(X˜i,X˜j)=exp−γXi∥Xi∥2−Xj∥Xj∥222.

ARBF(X)ij=RBF(X~i,X~j)=exp⁡(−γ‖Xi∥Xi∥2−Xj∥Xj∥2‖22).

Bars are normalized by their _l_ 2 norm in the computation of _A_ RBF, in order to limit the impact of variations of power between bars. The self-similarity of a bar is equal to _e0_ =1.

Parameter _γ_ is set relatively to the standard deviation of the pairwise Euclidean distances of all bars in the original matrix (self-distances excluded), to adapt the shape of the exponential function to the relative distribution of distances in the song. Hence, denoting as: σγσσ=std1≤i,j≤Bi≠jXi∥Xi∥2−Xj∥Xj∥222,wesetγ=12σσ=std1≤i,j≤Bi≠j⁡(‖Xi∥Xi∥2−Xj∥Xj∥2‖22),wesetγ=12σ.

The RBF function may be useful for MSA as the self-similarity of dissimilar elements fades rapidly due to the properties of the exponential function. Hence, the RBF similarity function emphasizes similar components ( _i.e_. homogeneous zones). The three self-similarities are presented in [Figure 3](https://transactions.ismir.net/articles/10.5334/tismir.167#F3), on the Barwise TF of song _POP01_ from RWC Pop.

![Cosine, Autocorrelation and RBF self-similarities for the song POP01 of RWC Pop](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688de8d7485.png)

Figure 3
Cosine, Autocorrelation and RBF self-similarities for the song _POP01_ of RWC Pop.

### 2.3 Barwise MSA Experiments

Section 2 is based on the hypothesis that the bar-scale is more relevant than other time discretizations (in particular the beat-scale) to study MSA in Western modern music. To support this hypothesis, we present hereafter three experiments studying the differences in performance between beat-aligned and barwise-aligned estimations.

#### 2.3.1 Aligning the annotations on the downbeats

As a preliminary experiment to study the impact of barwise alignment on the segmentation quality, we evaluate the loss in performance when aligning annotations on downbeats for both the RWC Pop (**[Goto et al., 2002](https://transactions.ismir.net/articles/10.5334/tismir.167#B11)**) and SALAMI (**[Smith et al., 2011](https://transactions.ismir.net/articles/10.5334/tismir.167#B33)**) datasets. In this experiment, each annotation is aligned with the closest estimated downbeat, and the barwise-aligned annotations are compared with the initial annotation using the standard metrics P0.5s, R0.5s, F0.5s and P3s, R3s, F3s (detailed in Section 4.1). Results are presented in [Table 1](https://transactions.ismir.net/articles/10.5334/tismir.167#T1). The RWC Pop annotations are barely impacted by the barwise alignment, suggesting that annotations are precisely located on downbeats. A loss in performance with short tolerances is observed on the annotations of the SALAMI dataset, either suggesting imprecise bar estimations or boundaries not located on the downbeats. Still, the levels of performance exhibited in [Table 1](https://transactions.ismir.net/articles/10.5334/tismir.167#T1) largely outperform the current state-of-the-art (≈ 80% _vs_ ≈ 54% for the F0.5s metric, respectively for the downbeat-aligned annotations in [Table 1](https://transactions.ismir.net/articles/10.5334/tismir.167#T1) and for Grill and Schlüter (**[2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**), whose results are presented in [Figure 12](https://transactions.ismir.net/articles/10.5334/tismir.167#F12)). In that sense, the loss in performance induced by downbeat alignment may be compensated if estimations are indeed more precise due to this alignment.

Table 1

Standard metrics (see Section 4.1) when aligning the reference annotations on the downbeats (compared to the original annotations).

|     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset |  | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| SALAMI | Annotation 1 | 82.47% | 82.14% | 82.30% | 99.94% | 99.56% | 99.74% |
|  | Annotation 2 | 80.97% | 80.92% | 80.94% | 99.92% | 99.84% | 99.88% |
| RWC Pop |  | 96.46% | 96.21% | 96.33% | 100% | 99.73% | 99.86% |
| * * * |

#### 2.3.2 Downbeat-alignment for several state-of-the-art algorithms

A second experiment consists of post-processing the boundary estimations of three unsupervised state-of-the-art algorithms (**[Foote, 2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**; **[McFee and Ellis, 2014a](https://transactions.ismir.net/articles/10.5334/tismir.167#B20)**; **[Serrà et al., 2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B31)**), computed with the _MSAF_ toolbox (**[Nieto and Bello, 2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B23)**), by aligning each boundary with the closest estimated downbeat. As these algorithms originally use beat-aligned features (resulting in beat-aligned estimations), this experiment compares beat-aligned estimations with downbeat-aligned estimations. Segmentation scores are presented in [Figure 4](https://transactions.ismir.net/articles/10.5334/tismir.167#F4) for both SALAMI and RWC Pop datasets.

![Segmentation results of state-of-the-art algorithms with different time discretizations](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688e1792e2e.png)

Figure 4
Segmentation results of state-of-the-art algorithms on the SALAMI-test and RWC Pop datasets, for beat-aligned (original) _vs_. downbeat-aligned boundaries. The SALAMI-test dataset is defined by Ullrich et al. (**[2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B35)**), and introduced in Section 4.2.1.

Results show that aligning estimated boundaries on downbeats results in a strong increase in performance for F0.5s, and to comparable results for F3s, on both datasets. Hence, aligned on downbeats, estimations are more accurate, but the F3s metric is not significantly impacted by this alignment. These results suggest that downbeat-alignment is beneficial on these datasets.

#### 2.3.3 Focusing on Foote’s algorithm

Finally, a third experiment compares the results obtained with different time discretizations for Foote’s algorithm (**[Foote, 2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**), implemented in the _MSAF_ toolbox (**[Nieto and Bello, 2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B23)**). In particular, this experiment compares the results when self-similarities are computed with beat-aligned and downbeat-aligned features.

As presented in Section 1.1, Foote’s algorithm estimates boundaries as points of high novelty. A novelty score is computed at each point of the self-similarity matrix by applying a kernel matrix, and this novelty score is finally post-processed into boundaries with a thresholding operation. In the original implementation, the Cosine self-similarity is computed on beat-synchronized features, _i.e_. one feature per beat. In this experiment, beats are estimated with the algorithm of Böck et al. (**[2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B4)**), which is one of the state-of-the-art algorithms in beat estimation, and is implemented in the _madmom_ toolbox.

As in Section 2.3.2, the original results are compared with the ones obtained when aligning the estimations on downbeats. In addition, we compare the beat-synchronized results with two new feature processing approaches: **bar-synchronized features**, _i.e_. one feature per bar (instead of one per beat), and the **Barwise TF matrix**,[2](https://transactions.ismir.net/articles/10.5334/tismir.167#n2) introduced in Section 2.2.

The kernel is of size 66 for the beat-synchronized features (as originally set in _MSAF_), and is of size 16 for both the bar-synchronized features and the Barwise TF matrix. Results are presented in [Tables 2](https://transactions.ismir.net/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/articles/10.5334/tismir.167#T3), respectively for the SALAMI-test and the RWC Pop dataset. In order to fairly compare the algorithms, we also fitted two hyperpameters of the original _MSAF_ implementation for the bar-scale, namely the size of median filtering applied to the input spectrogram and the standard deviation in the Gaussian filter applied to the novelty curve. These parameters were fitted in a train/test fashion, as detailed in Section 4.2.1.

Table 2

Different time synchronizations for the Foote (2000) algorithm on the SALAMI-test dataset. The SALAMI-test dataset is defined by Ullrich et al. (2014), and introduced in Section 4.2.1.

|     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Time synchronization |  | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beat-synchronized | Original | 26.98% | 34.58% | 29.21% | 50.10% | 63.30% | 54.02% |
|  | Re-aligned on downbeats | 31.05% | 39.15% | 33.33% | 50.08% | 62.95% | 53.78% |
| Bar-synchronized |  | 37.68% | 36.36% | 35.97% | 58.06% | 56.11% | 55.57% |
| Barwise TF Matrix |  | **39.22%** | **42.66%** | **39.67%** | **59.60%** | **64.82%** | **60.36%** |
| * * * |

Table 3

Different time synchronizations for the Foote (2000) algorithm on the RWC Pop dataset.

|     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Time synchronization |  | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beat-synchronized | Original | 31.86% | 24.38% | 27.29% | 67.21% | 51.92% | 57.95% |
|  | Re-aligned on downbeats | 42.30% | 32.82% | 36.52% | 66.67% | 51.44% | 57.44% |
| Bar-synchronized |  | 43.53% | 26.32% | 32.46% | 69.25% | 42.22% | 51.97% |
| Barwise TF Matrix |  | **53.09%** | **37.19%** | **43.30%** | **79.35%** | **56.03%** | **65.04%** |
| * * * |

Both [Tables 2](https://transactions.ismir.net/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/articles/10.5334/tismir.167#T3) conclude in the same direction: the best performance for the F0.5s and F3s metrics is obtained with the Barwise TF matrix. Similarly to Section 2.3.2, aligning beat-aligned estimations to downbeats in post-processing increases the performance for the F0.5s metric, indicating more precise estimations. It is worthwile noting that, using bar-synchronized instead of beat-synchronized features increases the performance on the SALAMI dataset, while it decreases it on the RWC Pop dataset.

However, the Barwise TF matrix representation appears to be beneficial for MSA on both datasets. In future experiments, we denote as “Foote-TF” the condition where Foote’s algorithm is applied to the Barwise-TF matrix, whose results are shown in [Tables 2](https://transactions.ismir.net/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/articles/10.5334/tismir.167#T3).

## 3\. Correlation “Block-Matching” Algorithm

With a self-similarity matrix as input, the Correlation “Block-Matching” segmentation algorithm (CBM) estimates boundaries by means of dynamic programming. This algorithm is detailed in this section, along with a study of important parameter settings which were not discussed in the previous work (**[Marmoret et al., 2020](https://transactions.ismir.net/articles/10.5334/tismir.167#B16)**, **[2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**), such as the block weighting kernels and the penalty functions. The CBM algorithm estimates boundaries based on the homogeneity/novelty and regularity criteria. The principles of dynamic programming are presented first, followed by the definition of a score function _u_ applied on segments.

### 3.1 Dynamic Programming for Boundary Retrieval

#### 3.1.1 Boundary retrieval problem

Given a music piece (song) sampled in time as _N_ time steps, the subtask of boundary retrieval can be defined as finding a segmentation (set of boundaries) _Z_ representing the start of each segment, _i.e_. ζ〚〛〚〛Z={ζi∈〚1,N〛,i∈〚1,E〛},EZ={ζi∈\[\[1,N\]\],i∈\[\[1,E\]\]},E representing the number of boundaries estimated in this song. The set of admissible segmentations is denoted as Θ, _i.e. Z_ ∈ Θ. Each segment _Si_ is composed of the time steps between two consecutive boundaries, _i.e_. 〚〛ζζSi={l∈〚1,N〛 \| ζi≤l<ζi+1}\\\[\
{S\_i}\\; = {l \\in \[\\kern-0.15em\[ 1,\\,\\,N \]\\kern-0.15em\] {\\rm{ \| }}{\\zeta \_i} \\le \\,\\,l < {\\rm{ }}{\\zeta \_{i + 1}}\\}\
\\\]. The second bound is exclusive as it represents the start of the next segment _Si_ +1. By definition, _E_ boundaries define _E-_ 1 segments. Boundary _ζi_ is called the **antecedent** of boundary _ζi_ +1.

#### 3.1.2 Barwise boundary retrieval problem

In the proposed barwise paradigm, the song is discretized into _B_ bars using _N = B_ \+ 1 bar boundaries. Hence, the first boundary is the start of the song, _i.e. ζ_ 1 = 1, the last boundary is the end of the last bar in the song,[3](https://transactions.ismir.net/articles/10.5334/tismir.167#n3) _i.e. ζE = B_ \+ 1, and each boundary is located on a bar, _i.e_. ∀ _i, ζi_ ∈ ⟦1 _, B_ \+ 1⟧. Each segment _Si_ is composed of the bar indices between two consecutive boundaries.

As a consequence, there exists[4](https://transactions.ismir.net/articles/10.5334/tismir.167#n4)(B−1E)(B−1E) different sets of boundaries composed of exactly _E_ boundaries, and, more generally, at most Σk=0B−1(B−1K)=2B−1Σk=0B−1⁡(B−1K)=2B−1 segmentations for each song. Hence, the segmentation problem admits a finite number of solutions, which can theoretically be solved in a combinatorial way. In practice though, evaluating all possible segmentations leads to an algorithm of exponential complexity O(2B)O(2B), considered intractable in practice.

#### 3.1.3 Dynamic programming

The boundary retrieval problem can be approached as an optimization problem (**[Jensen, 2006](https://transactions.ismir.net/articles/10.5334/tismir.167#B14)**; **[Sargent et al., 2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**). In particular, by associating a score _u_( _S_) to each potential segment _S_, the optimal segmentation _Z\*_ is the segmentation maximizing[5](https://transactions.ismir.net/articles/10.5334/tismir.167#n5) the sum of all its segment scores:

(4)

ζζ〛Z\*=argmaxZ∈Θ∑i=1E−1uζi,ζi+1−1=argmaxZ∈Θu(Z)

Z∗=argmaxZ∈Θ∑i=1E−1u(\[\[ζi,ζi+1−1\]\])=argmaxZ∈Θu(Z)

by extending notation _u_ for a set of segments.

The problem can be solved using a dynamic programming algorithm (**[Bellman, 1952](https://transactions.ismir.net/articles/10.5334/tismir.167#B1)**; **[Cormen et al., 2009, Chap. 15](https://transactions.ismir.net/articles/10.5334/tismir.167#B7)**), the principle of which is to solve a combinatorial optimization problem by dividing it into several independent subproblems. The independent subproblems are formulated in a recursive manner, and their solutions can be stitched together to form a solution to the original problem. Notice that in the current formulation of the segmentation problem, defined in Equation 4, each potential segment is evaluated independently, via its score, and is never compared with the others. In other terms, repetitions of the same section are not considered, while they could inform on the overall structure, typically considering the repetition criterion. Thus, the segmentation problem defined in Equation 4 is a relaxation of the general segmentation problem. This relaxation is considered because it allows to use principles of dynamic programming, by evaluating the score of all segments as independent subproblems. In particular, this relaxed problem is said to exhibit “optimal substructure” (**[Cormen et al., 2009](https://transactions.ismir.net/articles/10.5334/tismir.167#B7)**).

#### 3.1.4 Longest-path on a directed acyclic graph

Following the formulation of Jensen (**[2006](https://transactions.ismir.net/articles/10.5334/tismir.167#B14)**), the segmentation problem can be reframed into the problem of finding the longest path on a Directed Acyclic Graph (DAG). The rationale of the solution algorithm is that the optimal segmentation up to any given bar _bk_ can be found exactly by recursively evaluating the optimal segmentations up to each antecedent of _bk_, _i.e_. (without any constraint) all bars _bl < bk_, and the score of the segments ⟦ _bl, bk –_ 1⟧. Formally, denoting as Z\[1:bk\]\*Z\[1:bk\]∗ the optimal segmentation up to bar _bk_, the CBM algorithm consists of:

1. Lookup for {u(Z\[1:bl\]\*),∀bl<bk}{u(Z\[1:bl\]∗),∀bl<bk}, _i.e_. the optimal segmentation up to each antecedent, which is stored in an array when first computed,
2. Computing 〚〛{u(〚bl,bk−1〛),∀bl<bk}{u(\[\[bl,bk−1\]\]),∀bl<bk}, _i.e_. the segmentation score between bars _bl_ and _bk_,
3. Finding the best antecedent of _bk_, denoted as ζζbk−1\*ζbk−1∗, with the following equation:

(5)

ζ〛ζbk−1\*=argmaxbluZ\[1:bl\]\*+ubl,bk−1.

ζbk−1∗=argmaxbl⁡(u(Z\[1:bl\]∗)+u(\[\[bl,bk−1\]\])).

Finally, at the last iteration, the algorithm computes the best antecedent for _B_ \+ 1, _i.e_. the last downbeat of the song. Then, recursively, the algorithm is able to backtrack the best antecedent of this antecedent, and so on and so forth back to the first bar of the song, thus providing the optimal segmentation. A graph visualization for a 4-bar example is presented in [Figure 5](https://transactions.ismir.net/articles/10.5334/tismir.167#F5). Pseudo-code for the CBM algorithm, assuming that the score function _u_ is given, is detailed in the appendix (Algorithm 1).

![Example of computing an optimal segmentation with 4 bars](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688e4355ed6.png)

Figure 5
Example of computing an optimal segmentation with 4 bars.

In the end, for any bar _bk_, the optimal segmentation up to _bk_ can be computed in O(bk−1)O(bk−1) operations, _i.e_. parsing each antecedent only once. Hence, the solution algorithm boils down to O(B(B+1)2)O(B(B+1)2) evaluations, which corresponds to a polynomial complexity. In practice, we even limit the size of admissible segments to be at most 32 bars (set empirically), which further reduces the complexity.

#### 3.2 Score Function

Finally, the segmentation problem boils down to the definition of the score function 〚ζ〛u(〚i,ζi+1−1〛)u(\[\[i,ζi+1−1\]\]) for a segment. In the CBM algorithm and following (**[Sargent et al., 2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**), the score of each segment is defined as a mixed score function, presented in Equation 6 as the balanced sum of two terms:

(6)

ζζ〛ζζ〛λζζuζi,ζi+1−1=uKζi,ζi+1−1−λpζi+1−ζi.

u(\[\[ζi,ζi+1−1\]\])=uk\[\[ζi,ζi+1−1\]\]−λp(ζi+1−ζi).

The first term, 〚ζζ〛uK(〚ζi,ζi+1−1〛)uK(\[\[ζi,ζi+1−1\]\]), is based on the homogeneity criterion, and is presented in Section 3.2.1; the second one, ζζp(ζi+1−ζi)p(ζi+1−ζi), is based on the regularity criterion, and is presented in Section 3.2.2. Parameter _λ_ is a balancing parameter.

##### 3.2.1 Block weighting kernels

The first term _uK_ of the score function in Equation 6 is obtained from the self-similarity values within a segment. Practically, given a self-similarity matrix _A_( _X_), the score _uK_( _Si_) of segment 〚ζζ〛Si=〚ζi,ζi+1−1〛Si=\[\[ζi,ζi+1−1\]\] (of size _n = ζi+_ 1 – _ζi_) is computed by evaluating the self-similarity values restricted to _Si_, _i.e_. ζζA(XSi)=A(X\[ζi:ζi+1−1\])A(XSi)=A(X\[ζi:ζi+1−1\]). It can be understood as cropping the self-similarity _A_( _X_) on this particular segment, around the diagonal.

The CBM algorithm aims at favoring the homogeneity of estimated segments, _i.e_. favoring sections composed of similar elements. Thus, the score function _uK_ is defined so as to measure the inner similarity of a segment. In practice, this is obtained through weighting local self-similarity values, by using a (fixed) weighting kernel matrix _K_, such as:

(7)

uK:ℝn×n→ℝAXSi↦1n∑k=1n∑l=1nAXSiklKkl.

uK:Rn×n→RA(XSi)↦1n∑k=1n∑l=1nA(XSi)klKkl.

The kernel is called a “weighting kernel”. A first observation is that the weighting kernel needs to adapt to the size of the segment. A very simple kernel is a kernel matrix full of ones, _i.e_. K =1n×n𝟙K=1n×n, resulting in a score function equal to the sum of every element in the self-similarity matrix, normalized by the size of the segment. The normalization by the size of the segment is meant to turn the squared dependence of the size of the segment in the number of self-similarity values ( _n_ 2) into a linear dependence. A linear dependence is desired as it ensures a length- _n_ segment contributes similarly to the sum of segment scores as _n_ segments of length 1.

The design of the weighting kernel defines how to transform bar similarities into segment homogeneity, which is of particular importance for segmentation. The remainder of this section presents two types of kernels, namely the “full” kernel and the “band” kernel. We consider that the main diagonal in the self-similarity matrix is not informative regarding the overall similarity in the segment, as its values are normalized to one. Hence, for every weighting kernel _K_ used in the CBM algorithm, _Kii_ = 0, ∀ _i_.

**Full Kernel** The first kernel is called the “full” kernel, because it corresponds to a kernel full of 1s (except on the diagonal where it is equal to 0). The full kernel captures the average value of similarities in this segment, excluding the self-similarity values. Practically, denoting as _Kf_ the full kernel:

(8)

Kijf=1if i≠j0if i=j

Kijf={1ifi≠j0ifi=j

Hence, the score function associated with the full kernel is equal to:

(9)

uKf(Si)=1n∑k=1n∑l=1nAXSiklKklf=1n∑k=1n∑l=1,l≠knAXSikl

uKf(Si)=1n∑k=1n∑l=1nA(XSi)klKklf=1n∑k=1n∑l=1,l≠knA(XSi)kl

A full kernel of size 10 is presented in [Figure 6](https://transactions.ismir.net/articles/10.5334/tismir.167#F6).

![Full kernel of size 10](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688e917c786.png)

Figure 6
Full kernel of size 10.

**Band Kernels** A second class of kernels, called “band” kernels, are considered in order to emphasize short-term similarity. Indeed, in band kernels, the weighting score is computed on the pairwise similarities of a few bars in the segment only, depending on their temporal proximity: only close bars are considered. In practice, this can be obtained by defining a kernel with entries equal to 0, except on some upper- and sub-diagonals. The number of upper- and sub-diagonals is a parameter, corresponding to the maximal number of bars considered to evaluate the similarity, _i.e_. an upper bound on \| _bi–bj_ \| for a pair of bars ( _bi, bj_).

Hence, a band kernel is defined according to its number of bands, denoted as _v_, defining the _v_-band kernel _Kvb_ such that:

(10)

Kijvb=1if 1≤\|i−j\|≤v,0otherwise (i=j or \|i−j\|>v).

Kijvb={1if1≤\|i−j\|≤v,0otherwise(i=jor\|i−j\|>v).

Three band kernels, of size 10, are represented in [Figure 7](https://transactions.ismir.net/articles/10.5334/tismir.167#F7). Section 4 presents experiments which compare quantitatively the impact of the number of bands on the segmentation performance.

![Band kernels, of size 10](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688ef40f21c.png)

Figure 7
Band kernels, of size 10.

##### 3.2.2 Penalty functions

Sargent et al. (**[2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**) extended the score function of Jensen (**[2006](https://transactions.ismir.net/articles/10.5334/tismir.167#B14)**) to take into account both the homogeneity and the regularity criteria, resulting in Equation 6. In practice, this is obtained through defining a regularity penalty function _p_( _n_), corresponding to the second term in Equation 6, and penalizing segments according to their size _n_, to favor particular sizes.

The penalty function is based on prior knowledge, and aims at enforcing particular sizes of segments, which are known to be typical in a number of music genres, notably Pop music. In particular, [Figure 8](https://transactions.ismir.net/articles/10.5334/tismir.167#F8) presents the distributions of the sizes of segments, in terms of number of bars, in the annotations of both RWC Pop and SALAMI datasets. It appears that some sizes of segments are much more frequent in the annotations. Hence, penalty functions _p_ can be derived from these distributions.

![Distribution of segment sizes in terms of number of bars, in the annotations](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688f1f9e276.png)

Figure 8
Distribution of segment sizes in terms of number of bars, in the annotations.

Two different penalty functions _p_ are studied in this section, namely the “target-deviation” and “modulo” functions. In what follows, _n_ denotes the size of the segment, _i.e_. n = _ζi_ +1 – _ζi_.

**Target-Deviation Functions** The first set of penalty functions, called “target-deviation” and denoted as _ptd_, is defined by Sargent et al. (**[2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**). Target-deviation functions compute the difference between the size of the current estimated segment and a target size _τ_, raised to the power of a parameter _α_, _i.e. ptd_( _n_) = \| _n_ – _τ_ \| _α_ where parameter _α_ takes typical values in {0.5, 1, 2}. The target size is set by Sargent et al. (**[2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**) to 32, to favor segments of size 32 beats, in line with their respective evaluations of most frequent segment sizes. In our barwise context,[6](https://transactions.ismir.net/articles/10.5334/tismir.167#n6) _τ =_ 8, which is the most frequent segment size in both RWC Pop and SALAMI datasets.

This penalty function is adapted to enforce one size in particular, and tends to disadvantage all the others. Hence, this function is adapted to datasets where one size is predominant, which seems true for RWC Pop with MIREX 10 annotations (more than half of the segments in the annotation are of size 8 bars), but not so definite for the SALAMI dataset, where the segment sizes are more balanced between 4, 8, 12 and 16, as presented in [Figure 8](https://transactions.ismir.net/articles/10.5334/tismir.167#F8). In particular, segments of size 16 are strongly penalized (\|8–16\|α = 8 _α_).

**Modulo function** The second set of penalty functions, called “modulo functions”, is designed to favor particular segment sizes, directly based on prior knowledge. In this study, we only present the “modulo 8” function _pm8_( _n_) based on both RWC Pop and SALAMI annotations. Indeed, in both datasets, most segments are of size 8, and the remaining segments are generally of size 4, 12 or 16. Finally, outside of these sizes, even segments are more frequent than segments of odd sizes. Hence, the modulo 8 function models this distribution, as:

(11)

pm8(n)=0if n=814else, if n≡0mod412else, if n≡0mod21otherwise

pm8(n)={0ifn=814else,ifn≡0(mod4)12else,ifn≡0(mod2)1otherwise

Penalty values for the different cases were set quite intuitively, and would benefit from further investigation.

In order to mitigate both the weighting score function _uK_ and the penalty function _p_, we implemented an additional normalization step based on the weighted values obtained in each song, resulting in the score function defined in Equation 12.

(12)

ζζ〛ζζ〛λζζuζi,ζi+1−1=uKζi,ζi+1−1−umaxK8λpζi+1−ζi,

u(\[\[ζi,ζi+1−1\]\])=uk(\[\[ζi,ζi+1−1\]\])−umaxK8λp(ζi+1−ζi),

In Equation 12, umaxK8umaxK8 is the maximal weighting value obtained by sliding a kernel of size 8 on this self-similarity matrix, _i.e_. the highest score among all possible segments of size 8. This size of 8 for the kernel is chosen as the most frequent segment size in terms of number of bars in both RWC Pop and SALAMI datasets, as presented in [Figure 8](https://transactions.ismir.net/articles/10.5334/tismir.167#F8). Parameter _λ_ is a constant parameter, which is fitted as detailed in Section 4.

Finally, in the CBM algorithm, the score of each segment is defined as in Equation 12. The first term, _uK_(⟦ _ζi, ζi_ +1 – 1⟧), is a weighting score, measuring the self similarity of the segment. The second term, _p_( _ζi_ +1 – _ζi_), penalizes or favors the segment depending on its size. Both these scores are subject to design choices, which are studied and compared in the subsequent section.

## 4\. Experiments

### 4.1 Evaluation Metrics

The quality of the estimation obtained with the CBM algorithm is evaluated with the Hit-Rate metrics, comparing a set of estimated boundaries with a set of annotations by intersecting them with respect to a tolerance _t_ (Ong and Herrera, 2005; **[Turnbull et al., 2007](https://transactions.ismir.net/articles/10.5334/tismir.167#B34)**). In practice, given two sets of boundaries _Ze_ and _Za_ (respectively the sets of estimated and annotated boundaries), an estimated boundary ζζie∈Zeζie∈Ze is considered correct if it is close enough to an annotated boundary ζζja∈Zaζja∈Za (“close enough” meaning that the gap is no larger than the tolerance _t_), _i.e_. if ζ∃ζja∈Za∃ζja∈Za such that ζζζie−ζja≤t\|ζie−ζja\|≤t. Each estimated boundary can be coupled with a maximum of one annotated boundary, and _vice versa_. The set of correct boundaries subject to the tolerance _t_, denoted as _Ct_, contains at most as many elements as the annotations or the estimations, _i.e_. 0≤\|Ct\|≤min(\|Ze\|,\|Za\|)0≤\|Ct\|≤min(\|Ze\|,\|Za\|). In case of perfect concordance between _Ze_ and _Za, Ct = Ze = Za_. In practice, the concordance of _Ct_ with _Ze_ and _Za_ is evaluated by the precision _Pt_, recall _Rt_ and F-measure _Ft_:

- • Pt=\|Ct\|\|Ze\|Pt=\|Ct\|\|Ze\|, _i.e_. the proportion of accurately estimated boundaries among the total number of estimated boundaries.
- • Rt=\|Ct\|\|Za\|Rt=\|Ct\|\|Za\|, _i.e_. the proportion of accurately estimated boundaries among the total number of annotated boundaries.
- • Ft=2PtRtPt+RtFt=2PtRtPt+Rt is the harmonic mean of both aforementioned measures. The harmonic mean is less sensitive to large values than the arithmetic (standard) mean, and is conversely more strongly penalized by low values. Hence, a high F-measure requires both a high recall and a high precision.

These metrics are computed using the _mir\_eval_ toolbox (**[Raffel et al., 2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B28)**).

#### 4.1.1 Tolerances in absolute time

In the boundary retrieval subtask, conventions for the tolerance values are 0.5s (**[Turnbull et al., 2007](https://transactions.ismir.net/articles/10.5334/tismir.167#B34)**) and 3s (**[Ong and Herrera, 2005](https://transactions.ismir.net/articles/10.5334/tismir.167#B25)**). The 3-second tolerance, citing Ong and Herrera (**[2005](https://transactions.ismir.net/articles/10.5334/tismir.167#B25)**), is justified as being equal to “approximately 1 bar for a song of quadruple meter \[NB: 4 beats per bar, _e.g_. 4444 metric\] with 80 bpm in tempo”, while the 0.5 second tolerance is within the order of magnitude corresponding to the beat. In this work, we use both tolerance values to compare our algorithm with the standard algorithms, leading to 6 metrics P0.5s, R0.5s, F0.5s and P3s, R3s, F3s.

#### 4.1.2 Barwise-aligned tolerances

In this work, estimated boundaries are located on downbeat estimates, as explained and motivated in Section 2. In that sense, rather than evaluating the estimates in absolute time, we align each annotation with the closest estimated downbeat, leading to barwise-aligned annotations. This allows us to introduce additional metrics: P0bar, R0bar, F0bar and P1bar, R1bar, F1bar. The first three metrics ( _e.g_. F0bar) consider that the tolerance is set to 0 bars, _i.e_. expecting estimates and annotations to fall precisely on the same downbeat, and the latter three metrics ( _e.g_. F1bar) set the tolerance to exactly one bar between estimates and annotations. In particular, these metrics will be used to compare different settings of our algorithm.

### 4.2 Parametrization of the Algorithm

The CBM algorithm is evaluated on the boundary retrieval task on the entire RWC Pop dataset (**[Goto et al., 2002](https://transactions.ismir.net/articles/10.5334/tismir.167#B11)**), and on the test subset of SALAMI (**[Smith et al., 2011](https://transactions.ismir.net/articles/10.5334/tismir.167#B33)**), defined by Ullrich et al. (**[2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B35)**). The three similarity functions defined in Section 2.2 are used to compute the self-similarity matrices, namely Cosine, Autocorrelation and RBF. The CBM algorithm itself is subject to the choice of kernel, and particularly to the number of bands when using a band kernel. In addition, the score function depends on the design of the penalty function. Rather than studying all of these parameters at the same time, experiments focus on each aspect independently. In particular, the experiments aim at answering the following three questions:

- – _Which similarity function is the most suitable for boundary retrieval in our context?_
- – _Which weighting kernel is the most suitable for boundary retrieval in our context?_
- – _Which penalty function is the most suitable for boundary retrieval in our context?_

Each question is addressed sequentially, and the conclusion of each question serves as the basis to study the next ones.

#### 4.2.1 Train/test datasets

These questions are addressed by comparing several parameters in a train/test fashion: a subset of the SALAMI dataset, called “SALAMI-train”, is used to evaluate several parameters, and the best one in this subset is evaluated on the remainder of the SALAMI dataset, called “SALAMI-test”, and on the entire RWC Pop dataset. The division between SALAMI-train and SALAMI-test is defined by Ullrich et al. (**[2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B35)**), based on the MIREX evaluation dataset. The details are available online,[7](https://transactions.ismir.net/articles/10.5334/tismir.167#n7) and are uploaded along with experimental Notebooks on the open-source dataset.[8](https://transactions.ismir.net/articles/10.5334/tismir.167#n8) The SALAMI-train dataset contains 849 songs, and the SALAMI-test dataset contains 485 songs.[9](https://transactions.ismir.net/articles/10.5334/tismir.167#n9) The entire RWC Pop dataset contains 100 songs, resulting in a total of 585 songs for testing.

#### 4.2.2 Self-similarity matrices

Firstly, we study the impact of the design of the similarity function on the performance of the CBM algorithm. To do so, we use the CBM algorithm with the full kernel, as it does not need the fitting of the number of bands, and we do not use a penalty function. The boundary retrieval performance is presented in [Table 4](https://transactions.ismir.net/articles/10.5334/tismir.167#T4) for the train dataset.

Table 4

Boundary retrieval performance with the different self-similarities on the train dataset (Full kernel, no penalty function).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Self-similarity | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| Cosine | **50.83%** | 30.82% | 36.77% | 62.80% | 37.72% | 45.19% |
| Autocorrelation | 32.59% | **64.69%** | 41.30% | 42.10% | **83.73%** | 53.41% |
| RBF | 50.27% | 45.38% | **45.84%** | **64.79%** | 58.81% | **59.30%** |
| * * * |

The RBF self-similarity is the best-performing self-similarity in terms of F-measure (with both tolerances), hence suggesting a better boundary estimation on average than the other similarity functions. The results obtained with the RBF similarity function on the test datasets are presented in [Table 5](https://transactions.ismir.net/articles/10.5334/tismir.167#T5).

Table 5

Boundary retrieval performance with the RBF self-similarity, on both test datasets (Full kernel, no penalty function).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| SALAMI – test | 48.52% | 48.65% | 46.68% | 62.76% | 63.09% | 60.51% |
| RWC Pop | 60.72% | 53.61% | 56.01% | 77.68% | 67.62% | 71.09% |
| * * * |

The precision/recall trade-offs depend on the self-similarity matrices, and deserve to be studied to give further information on the quality of the estimated segmentations. The Cosine self-similarity exhibits a higher precision than recall on average, which suggests an under-segmentation, _i.e_. estimating too few boundaries. Conversely, the Autocorrelation self-similarity results in a higher recall than precision, suggesting over-segmentation. The RBF self-similarity performance is more balanced between both metrics.

These conclusions can be confirmed by studying the distribution of the sizes of the estimated segments, as presented in [Figure 9](https://transactions.ismir.net/articles/10.5334/tismir.167#F9) on the SALAMI-train dataset. These distributions must be compared with the distribution of segment sizes in the annotations, presented in [Figure 8](https://transactions.ismir.net/articles/10.5334/tismir.167#F8).

![Distribution of segment sizes, with the full kernel and different self-similarities](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688f7478a2e.png)

Figure 9
Distribution of segment sizes, with the full kernel, according to the self-similarity matrix. Results on the SALAMI-train dataset.

The distribution of segment sizes with the RBF self-similarity is visually the closest one to the distribution of annotations, which we confirm numerically by studying the Kullback-Leibler (KL) divergences between the distribution of the sizes of the estimated segments and of the annotated ones. The KL-divergences are respectively equal to 2.25, 0.85 and 0.35 for the Cosine, Autocorrelation and RBF similarity functions. Again, this suggests that the RBF similarity function is the most suitable.

#### 4.2.3 Block weighting kernels

Secondly, an important parameter in the CBM algorithm is the design of the kernel. We thus compare the full kernel with band kernels, the number of bands varying from 1 to 16. Results on the SALAMI-train dataset, computed on the RBF self-similarity matrices, and focusing on the F-measures, are presented in [Figure 10](https://transactions.ismir.net/articles/10.5334/tismir.167#F10). The 7-band kernel stands out as the best-performing kernel, even if performance is close to the 15-band kernel.

![Boundary retrieval performance with different kernels](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688fb68ff8c.png)

Figure 10
Boundary retrieval performance (F-measures only) according to the full and band kernels (with different numbers of bands). Results on the train dataset with RBF self-similarity matrices.

The differences in performance between the different kernels may be explained by [Figure 11](https://transactions.ismir.net/articles/10.5334/tismir.167#F11), which presents the distribution of segment sizes according to the number of bands. The 7-band kernel leads to a majority of estimated segments of size 8 (more than 50%, twice as much as in the annotations), which is the most common segment size in the annotation, while the 15-band kernel mostly computes segments of size 16, and the full kernel is well distributed across the different segment sizes. The annotations are mostly composed of segments of size 8, then 4, 12 and 16. Hence, while the 7-band kernel does not accurately represent the annotations, it obtains better boundary retrieval performance than the other ones, indicating that this latter distribution is beneficial to the boundary estimation overall.

![Distribution of estimated segment sizes, according to different kernels, on the train dataset](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65688fde1b906.png)

Figure 11
Distribution of estimated segment sizes, according to different kernels, on the train dataset.

As an additional conclusion, the number of bands in the kernel largely influences the distribution of segment sizes, in particular the most frequent segment size. As a general trend, it seems that a kernel with _v_ bands favors segments of size _v +_ 1\. We assume that this behavior stems from the fact that, for a _v_-band kernel and a large segment of size _n > v_, the number of elements equal to 0 is large, but the normalization remains adapted to kernels with _n2_ values. We found in practice that this effect could be dampened by normalizing the score associated with each kernel by the number of nonzero values plus the number of elements in the diagonal instead of the size of the kernel, as (**[Shiu et al., 2006](https://transactions.ismir.net/articles/10.5334/tismir.167#B32)**) did, but this resulted in all kernels performing similarly to the full kernel, hence performing worse than the 7-band one.

Finally, as the 7-band kernel is the best-performing one, we fixed this kernel for both test datasets. Results obtained with this kernel are presented in [Table 6](https://transactions.ismir.net/articles/10.5334/tismir.167#T6).

Table 6

Boundary retrieval performance with the 7-band kernel, on both test datasets (RBF self-similarity, no penalty function).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| SALAMI – test | 37.24% | 59.80% | 44.33% | 50.38% | 80.52% | 59.88% |
| RWC Pop | 59.41% | 68.19% | 62.82% | 75.53% | 86.56% | 79.81% |
| * * * |

#### 4.2.4 Penalty functions

Finally, the last experiments focus on the penalty functions. In this set of experiments, we compare the target deviation functions, with α ∈ {0.5, 1, 2}, with the modulo 8 function. The CBM algorithm is parametrized with the 7-band kernel, and is applied on the RBF self-similarity matrices. The parameter _λ_, balancing the penalty function, takes values between 11001100 and 210210, with a step of 11001100. This parameter is fitted on the SALAMI-train dataset. Results are presented in [Table 7](https://transactions.ismir.net/articles/10.5334/tismir.167#T7).

Table 7

Boundary retrieval performance depending on the penalty function, for the SALAMI-train dataset, with the RBF self-similarity and the 7-band kernel.

|     |     |     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Penalty function |  | Best _λ_ | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| Without penalty |  | – | 40.26% | 57.38% | 45.81% | 54.26% | **77.67%** | 61.81% |
| * * * |
| Target deviation | αα=12α=12 | 0.01 | 40.38% | 57.36% | 45.88% | 54.37% | 77.57% | 61.84% |
| * * * |
| _α =_ 1 | 0.01 | 40.45% | 56.98% | 45.81% | 54.61% | 77.20% | **61.89%** |
| * * * |
| _α = 2_ | 0.01 | 39.75% | 54.32% | 44.43% | **54.93%** | 75.31% | 61.46% |
| * * * |
| Modulo 8 |  | 0.04 | **41.04%** | **58.34%** | **46.63%** | 54.25% | 77.44% | 61.72% |
| * * * |

The modulo 8 function appears to slightly improve boundary retrieval performance for the metrics with a tolerance of 0 bar, indicating a more accurate estimation, but results with a tolerance of 1 bar are not strongly impacted by the choice of the penalty function. Results are close between the different penalty functions, except for the target deviation with a large _α_, which results in worse performance than the other conditions.

Overall, it seems that the modulo 8 function is the most suitable penalty function to estimate segments accurately. Hence, we use this penalty function for the test results, presented in [Table 8](https://transactions.ismir.net/articles/10.5334/tismir.167#T8), with parameter _λ =_ 0.04, as optimized on the SALAMI-train dataset.

Table 8

Boundary retrieval performance with the modulo 8 penalty function ( _λ =_ 0.04), on both test datasets (RBF self-similarity, 7-band kernel).

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| Dataset | P0bar | R0bar | F0bar | P1bar | R1bar | F1bar |
| * * * |
| SALAMI – test | 38.36% | 60.96% | 45.44% | 50.76% | 80.51% | 60.09% |
| RWC Pop | 62.11% | 70.05% | 65.17% | 77.35% | 86.95% | 81.02% |
| * * * |

#### 4.2.5 Experimental conclusions

In light of these results, we finally sum up the situation regarding the choice of settings for the CBM algorithm.

1. _In our context, the RBF self-similarity matrix is the most suitable self-similarity matrix for boundary retrieval_.
2. _In our context, the 7-band kernel is the most suitable kernel for boundary retrieval_.
3. _In our context, the modulo 8 penalty function is the most suitable penalty function for boundary retrieval_.

#### 4.2.6 Metrics with tolerance in absolute time

As mentioned in Section 4.1, standard metrics for boundary retrieval performance consider the tolerance in absolute time ( _e.g_. F0.5s and F3s metrics), while we opted for boundary-aligned metrics in our experiments. Hence, [Table 9](https://transactions.ismir.net/articles/10.5334/tismir.167#T9) compares the boundary retrieval performance obtained when the tolerance is defined relatively to the bars and in absolute time, which allows to compare with state-of-the-art algorithms. Boundary retrieval performance is almost equivalent on the RWC Pop dataset, and slightly altered for the metrics with short tolerances on the SALAMI dataset (F0bar and F0.5s). These discrepancies may be explained by the less precise downbeat alignment of annotations in the SALAMI dataset, presented in [Table 1](https://transactions.ismir.net/articles/10.5334/tismir.167#T1). Overall though, results remain similar, which tends to confirm the hypothesis of Ong and Herrera (2005) that a tolerance of 3 seconds corresponds approximately to a tolerance of 1 bar.

Table 9

Boundary retrieval performance, comparing the F-measures with tolerance expressed barwise and in absolute time.

|     |     |     |     |     |
| --- | --- | --- | --- | --- |
| * * * |
| Dataset | F0bar | F0.5s | F1bar | F3s |
| * * * |
| SALAMI-test | 45.44% | 42.00% | 60.09% | 60.61% |
| * * * |
| RWC Pop | 65.17% | 64.44% | 81.02% | 80.64% |
| * * * |

### 4.3 Comparison with State-of-the-Art Algorithms

We compare the boundary retrieval performance obtained by the Foote-TF (introduced in Section 2.3.3) and the CBM algorithms with state-of-the-art algorithms. The performance of the CBM algorithm is obtained using the hyperparameters learned in Section 4.2.

This work considers seven different algorithms as state-of-the-art, categorized as either unsupervised or supervised algorithms, _i.e_. algorithms that either estimate boundaries without the use of training examples or analyze annotated examples before making predictions: four unsupervised algorithms (**[Foote, 2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**; **[McFee and Ellis, 2014a](https://transactions.ismir.net/articles/10.5334/tismir.167#B20)**; **[Serrà et al., 2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B31)**; **[McCallum, 2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B19)**) and three supervised algorithms (**[Grill and Schlüter, 2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**; **[Wang et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**; **[Salamon et al., 2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B29)**). We additionally use previous work on the CBM algorithm (**[Marmoret et al., 2022b](https://transactions.ismir.net/articles/10.5334/tismir.167#B17)**) as a baseline.

All state-of-the-art algorithms use beat-aligned features, except Grill and Schlüter (**[2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**), who use a fixed hop length and Wang et al. (**[2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**), who use downbeat-aligned features. Results for Foote (**[2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**); McFee and Ellis, (**[2014a](https://transactions.ismir.net/articles/10.5334/tismir.167#B20)**); Serrà et al. (**[2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B31)**) are computed with the _MSAF_ toolbox (**[Nieto and Bello, 2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B23)**), and realigned on downbeats in post-processing. Results for the CNN (**[Grill and Schlüter, 2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**) are extracted from the 2015 MIREX contest. Results for McCallum (**[2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B19)**); Wang et al. (**[2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**); Salamon et al. (**[2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B29)**) are copied from the respective articles.

[Figures 12](https://transactions.ismir.net/articles/10.5334/tismir.167#F12) and [13](https://transactions.ismir.net/articles/10.5334/tismir.167#F13) compare the results obtained with the CBM and the Foote-TF algorithms with those of the state-of-the-art algorithms.[10](https://transactions.ismir.net/articles/10.5334/tismir.167#n10) In this comparison, the CBM algorithm globally outperforms the other unsupervised segmentation methods, most of the supervised algorithms, and is competitive for the metric F3s with the global (supervised) state-of-the-art (**[Grill and Schlüter, 2015](https://transactions.ismir.net/articles/10.5334/tismir.167#B12)**). These results are promising and show the potential of the CBM algorithm, which is performing well despite its relative simplicity. Additionally, results of the CBM algorithm are on par with those of Foote-TF on the SALAMI dataset, showcasing interest for the Barwise TF representation.[11](https://transactions.ismir.net/articles/10.5334/tismir.167#n11)

![Boundary retrieval performance (CBM and state-of-the-art), SALAMI dataset](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/6568900363b44.png)

Figure 12
Boundary retrieval performance of the CBM algorithm on the SALAMI dataset, compared to state-of-the-art algorithms. Hatched bars correspond to supervised algorithms. The star \* represents algorithms where the evaluation subset is not exactly the same as ours, thus preventing accurate comparison.

![Boundary retrieval performance (CBM and state-of-the-art), RWC Pop dataset](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65689027afa3b.png)

Figure 13
Boundary retrieval performance of the CBM algorithm on the RWC Pop dataset, compared to state-of-the-art algorithms. Hatched bars correspond to supervised algorithms.

### 4.4 CBM: Bar-Scale _vs_. Beat-Scale

In order to distinguish the impact of barwise-alignment and of the CBM algorithm itself on the segmentation results, we compare results obtained on the Barwise TF matrix, presented above, with results obtained on the “Beatwise TF matrix”, _i.e_. the equivalent of the Barwise TF matrix at the beat-scale. Following the intuition that most bars in Western modern music are composed of 4 beats per bar, the Beatwise TF matrix is sampled with _T =_ 24 samples per beat, _i.e_. 964964. Beats are estimated with the algorithm of Böck et al. (**[2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B4)**), implemented in the _madmom_ toolbox, as in Section 2.3. For fairer comparison, the results at both beatwise and barwise scales are computed without penalty function. Corresponding results are presented in [Tables 10](https://transactions.ismir.net/articles/10.5334/tismir.167#T10) and [11](https://transactions.ismir.net/articles/10.5334/tismir.167#T11).

Table 10

CBM algorithm, performed on Barwise TF matrix _vs_. Beatwise TF matrix, on the SALAMI-test dataset. For fairer comparison, results at both scales are computed without penalty function.

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| SALAMI | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beatwise (cosine, 63-band kernel) | **35.90%** | 41.61% | 37.36% | **55.75%** | 64.52% | 58.03% |
| Barwise (RBF, 7-band kernel) | 34.49% | **54.56%** | **41.04%** | 50.70% | **80.78%** | **60.51%** |
| * * * |

Table 11

CBM algorithm, performed on Barwise TF matrix _vs_. Beatwise TF matrix, on RWC Pop. For fairer comparison, results at both scales are computed without penalty function.

|     |     |     |     |     |     |     |
| --- | --- | --- | --- | --- | --- | --- |
| * * * |
| RWC Pop | P0.5s | R0.5s | F0.5s | P3s | R3s | F3s |
| * * * |
| Beatwise (cosine, 63-band kernel) | 46.22% | 44.38% | 44.57% | 72.54% | 68.85% | 69.51% |
| Barwise (RBF, 7-band kernel) | **59.09%** | **67.13%** | **62.28%** | **75.17%** | **85.90%** | **79.47%** |
| * * * |

Results confirm that barwise-alignment is beneficial for the performance of the CBM algorithm, especially on the RWC Pop dataset, but the CBM algorithm with beat-aligned features obtains similar or better performance than the unsupervised state-of-the-art algorithms (**[Foote, 2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**; **[McFee and Ellis, 2014a](https://transactions.ismir.net/articles/10.5334/tismir.167#B20)**; **[Serrà et al., 2014](https://transactions.ismir.net/articles/10.5334/tismir.167#B31)**; **[McCallum, 2019](https://transactions.ismir.net/articles/10.5334/tismir.167#B19)**), and is competitive with the supervised algorithm of Wang et al. (**[2021](https://transactions.ismir.net/articles/10.5334/tismir.167#B36)**) on both datasets for the metric F3s.

## 5\. Conclusions

This article presented the CBM algorithm for performing Music Structure Analysis on audio signals, where boundaries between musical sections are computed by maximizing the homogeneity of each segment composing the segmentation, using dynamic programming under a penalty function. Moreover, barwise processing of music is shown to increase segmentation performance, using the Barwise TF matrix. This work has also investigated several metrics to represent similarities between pairs of bars in a song. While the CBM algorithm has room for improvement, it achieves a level of performance which is competitive to the state-of-the-art, and therefore appears as a meaningful approach to investigate a variety of music representations without needing large collections of training data.

The design of the kernel clearly impacts boundary retrieval performance. Hence, future work could focus on studying alternative types of kernels. The kernel values could depend on the particular song or dataset considered, or follow particular statistical distributions. Of particular interest could be the learning of such kernels instead of an (empirical) definition. These latter comments are also valid for the penalty functions, whose values were set quite empirically, and which would benefit from deeper investigation. The number of bands in the weighting kernels seems to enforce particular segment sizes. This effect can be mitigated with normalization, or, conversely, further exploited, for instance by using different kernels concurrently, each one accounting for a different level of structure, hence studying segmentation hierarchically.

Weighting kernels presented in this article focus on the homogeneity of each segment, but other kernels could be considered in order to account for repetition in the song. In fact, the proposed framework is highly customizable with respect to weighting kernels, and could be adapted to the expected shape of segments. In particular, we expect that bridging this work with previous work (**[Foote, 2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**) could further enhance performance.

## 6\. Reproducibility

All the code used in this article is contained in the open-source toolbox (**[Marmoret et al., 2022a](https://transactions.ismir.net/articles/10.5334/tismir.167#B15)**), along with experimental Notebooks used to compute the experimental results.8

## A Algorithm, in details

The detailed algorithm, in pseudo-code, is presented hereafter.

Practically, the advantage of the algorithm is to be able to store in memory both the optimal antecedent for each bar and the scores of the optimal segmentation up to each bar when they are computed for the first time, respectively denoted as the arrays _A\*_ and _U_ in Algorithm 1.

|     |
| --- |
| * * * |
| **Algorithm 1** CBM algorithm, computing the optimal segmentation given a score function _U_(). |
| * * * |
| **Input:** Bars { _bk_ ∈ ⟦1 _, B_⟧}, score function _u_<br>**Output:** Optimal segmentation _Z_\\* = { _ζi_} |
| ![](https://storage.googleapis.com/jnl-up-j-tismir-files/journals/1/articles/167/65689070b0012.png) |
| * * * |

## Notes

01. [www.music-ir.org/mirex/wiki/2016:Audio\_Downbeat\_Estimation\_Results](https://www.music-ir.org/mirex/wiki/2016:Audio_Downbeat_Estimation_Results). [Jump to footnote location n1](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn1)

02. In this experiment, the Barwise TF matrix is computed on the same features as in the implementation of the algorithm of Foote (**[2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**) in _MSAF_ ( _i.e_. chroma features). [Jump to footnote location n2](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn2)

03. As the song contains _B_ bars, _B_ \+ 1 represents the end of the last bar, _i.e_. the last downbeat of the song. [Jump to footnote location n3](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn3)

04. As each set of boundaries must contain the first and last downbeats of the song, at most 2 _B_–1 sets of boundaries can be obtained. [Jump to footnote location n4](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn4)

05. In details, both Jensen (**[2006](https://transactions.ismir.net/articles/10.5334/tismir.167#B14)**) and Sargent et al. (**[2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B30)**) introduced the optimal segmentation as the minimum of a cost function, when it is rather defined here as a maximum. It actually depends on the way of conceiving the score function _u_, and, in particular, by defining a cost function equal to the inverse of the score function _u_, both problems are equivalent. [Jump to footnote location n5](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn5)

06. Note that 8 bars containing 4 beats each leads to 32 beats. 4 beats per bar is a frequent value for Western Pop music. [Jump to footnote location n6](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn6)

07. [jan-schlueter.de/pubs/2014\_ismir/](https://jan-schlueter.de/pubs/2014_ismir/). [Jump to footnote location n7](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn7)

08. [https://gitlab.imt-atlantique.fr/a23marmo/autosimilarity\_segmentation/-/tree/TISMIR](https://gitlab.imt-atlantique.fr/a23marmo/autosimilarity_segmentation/-/tree/TISMIR). [Jump to footnote location n8](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn8)

09. There is a slight difference in the number of songs in the dataset due to some songs being missing in our version of the SALAMI dataset. [Jump to footnote location n9](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn9)

10. A careful reader will notice that results of Foote (**[2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**) in [Figures 12](https://transactions.ismir.net/articles/10.5334/tismir.167#F12) and [13](https://transactions.ismir.net/articles/10.5334/tismir.167#F13) are not exactly the same as those obtained in [Tables 2](https://transactions.ismir.net/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/articles/10.5334/tismir.167#T3). We explain these discrepancies by the use of different beatwise estimation algorithms: the _madmom_ toolbox for [Figures 12](https://transactions.ismir.net/articles/10.5334/tismir.167#F12) and [13](https://transactions.ismir.net/articles/10.5334/tismir.167#F13), and the original implementation in the _MSAF_ toolbox for [Tables 2](https://transactions.ismir.net/articles/10.5334/tismir.167#T2) and [3](https://transactions.ismir.net/articles/10.5334/tismir.167#T3). [Jump to footnote location n10](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn10)

11. We recall here that the Barwise TF matrix of the Foote-TF algorithm uses the parameters of Foote (**[2000](https://transactions.ismir.net/articles/10.5334/tismir.167#B9)**), _i.e_. Chromagrams and Cosine self-similarity matrix. Still, Foote’s algorithm implementation in Nieto and Bello (**[2016](https://transactions.ismir.net/articles/10.5334/tismir.167#B23)**) also uses pre-processing steps which benefit the algorithm, and could benefit the CBM algorithm too. Studying these types of bridges between both algorithms is left to future work. [Jump to footnote location n11](https://transactions.ismir.net/articles/10.5334/tismir.167#xrn11)


## Funding Information

This work is partly supported by ANR JCJC project LoRAiA (ANR-20-CE23-0010).

## Competing Interests

AM has worked with both Simon Leglaive and Nancy Bertin as part of this work.

JC is partly funded by ANR JCJC project LoRAiA ANR-20-CE23-0010.

FB is a member of the ISCA Advisory Council (IAC), and Editor-in-Chief of the Journal "Speech Communication".

## References

- Bellman, R. (1952). On the theory of dynamic programming. _Proceedings of the National Academy of Sciences_, 38(8):716–719. DOI: [https://doi.org/10.1073/pnas.38.8.716](https://doi.org/10.1073/pnas.38.8.716) [Jump to citation B1](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B1)

- Bengio, Y., Courville, A., and Vincent, P. (2013). Representation learning: A review and new perspectives. _IEEE Transactions on Pattern Analysis and Machine Intelligence_, 35(8):1798–1828. DOI: [https://doi.org/10.1109/TPAMI.2013.50](https://doi.org/10.1109/TPAMI.2013.50) [Jump to citation B2](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B2)

- Böck, S. and Davies, M. E. (2020). Deconstruct, analyse, reconstruct: How to improve tempo, beat, and downbeat estimation. In International Society for Music Information Retrieval Conference (ISMIR), pages 574–582. [Jump to citation B3](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B3)

- Böck, S., Davies, M. E., and Knees, P. (2019). Multitask learning of tempo and beat: Learning one to improve the other. In International Society for Music Information Retrieval Conference (ISMIR), pages 486–493. [Jump to citation B4](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B4)

- Böck, S., Korzeniowski, F., Schlüter, J., Krebs, F., and Widmer, G. (2016a). Madmom: A new Python audio and music signal processing library. In Proceedings of the 24th ACM International Conference on Multimedia, pages 1174–1178. DOI: [https://doi.org/10.1145/2964284.2973795](https://doi.org/10.1145/2964284.2973795) [Jump to citation B5](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B5)

- Böck, S., Krebs, F., and Widmer, G. (2016b). Joint beat and downbeat tracking with recurrent neural networks. In International Society for Music Information Retrieval Conference (ISMIR), pages 255–261. [Jump to citation B6](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B6)

- Cormen, T. H., Leiserson, C. E., Rivest, R. L., and Stein, C. (2009). _Introduction to Algorithms_. MIT press, 3rd edition. [Jump to citation B7](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B7)

- de Berardinis, J., Vamvakaris, M., Cangelosi, A., and Coutinho, E. (2020). Unveiling the hierarchical structure of music by multi-resolution community detection. _Transactions of the International Society for Music Information Retrieval_, 3(1):82–97. DOI: [https://doi.org/10.5334/tismir.41](https://doi.org/10.5334/tismir.41) [Jump to citation B8](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B8)

- Foote, J. (2000). Automatic audio segmentation using a measure of audio novelty. In _IEEE International Conference on Multimedia and Expo_, pages 452–455. DOI: [https://doi.org/10.1109/ICME.2000.869637](https://doi.org/10.1109/ICME.2000.869637) [Jump to citation B9](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B9)

- Fuentes, M., McFee, B., Crayencour, H. C., Essid, S., and Bello, J. P. (2019). A music structure informed downbeat tracking system using skip-chain conditional random fields and deep learning. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 481–485. DOI: [https://doi.org/10.1109/ICASSP.2019.8682870](https://doi.org/10.1109/ICASSP.2019.8682870) [Jump to citation B10](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B10)

- Goto, M., Hashiguchi, H., Nishimura, T., and Oka, R. (2002). RWC Music Database: Popular, Classical and Jazz Music Databases. In International Conference on Music Information Retrieval (ISMIR), pages 287–288. [Jump to citation B11](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B11)

- Grill, T. and Schlüter, J. (2015). Music boundary detection using neural networks on combined features and two-level annotations. In International Society for Music Information Retrieval Conference (ISMIR), pages 531–537. DOI: [https://doi.org/10.1109/EUSIPCO.2015.7362593](https://doi.org/10.1109/EUSIPCO.2015.7362593) [Jump to citation B12](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B12)

- Hung, Y.-N., Wang, J.-C., Song, X., Lu, W.-T., and Won, M. (2022). Modeling beats and downbeats with a time-frequency transformer. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 401–405. DOI: [https://doi.org/10.1109/ICASSP43922.2022.9747048](https://doi.org/10.1109/ICASSP43922.2022.9747048) [Jump to citation B13](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B13)

- Jensen, K. (2006). Multiple scale music segmentation using rhythm, timbre, and harmony. _EURASIP Journal on Advances in Signal Processing_, 2007:1–11. DOI: [https://doi.org/10.1155/2007/73205](https://doi.org/10.1155/2007/73205) [Jump to citation B14](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B14)

- Marmoret, A., Cohen, J., and Bimbot, F. (2022a). as\_seg: Module for computing and segmenting autosimilarity matrices. [https://gitlab.inria.fr/amarmore/autosimilarity\_segmentation](https://gitlab.inria.fr/amarmore/autosimilarity_segmentation). [Jump to citation B15](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B15)

- Marmoret, A., Cohen, J. E., Bertin, N., and Bimbot, F. (2020). Uncovering audio patterns in music with nonnegative Tucker decomposition for structural segmentation. In International Society for Music Information Retrieval Conference (ISMIR), pages 788–794. [Jump to citation B16](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B16)

- Marmoret, A., Cohen, J. E., and Bimbot, F. (2022b). Barwise compression schemes for audio-based music structure analysis. In 19th Sound and Music Computing Conference (SMC 2022). [Jump to citation B17](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B17)

- Mauch, M., Noland, K. C., and Dixon, S. (2009). Using musical structure to enhance automatic chord transcription. In International Society for Music Information Retrieval Conference (ISMIR), pages 231–236. [Jump to citation B18](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B18)

- McCallum, M. C. (2019). Unsupervised learning of deep features for music segmentation. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 346–350. DOI: [https://doi.org/10.1109/ICASSP.2019.8683407](https://doi.org/10.1109/ICASSP.2019.8683407) [Jump to citation B19](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B19)

- McFee, B. and Ellis, D. (2014a). Analyzing song structure with spectral clustering. In International Society for Music Information Retrieval Conference (ISMIR), pages 405–410. [Jump to citation B20](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B20)

- McFee, B. and Ellis, D. P. (2014b). Learning to segment songs with ordinal linear discriminant analysis. In IEEE International Conference on Acoustics, Speech and Signal Processing (ICASSP), pages 5197–5201. DOI: [https://doi.org/10.1109/ICASSP.2014.6854594](https://doi.org/10.1109/ICASSP.2014.6854594) [Jump to citation B21](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B21)

- McFee, B., Nieto, O., Farbood, M. M., and Bello, J. P. (2017). Evaluating hierarchical structure in music annotations. _Frontiers in Psychology_, 8: 1337. DOI: [https://doi.org/10.3389/fpsyg.2017.01337](https://doi.org/10.3389/fpsyg.2017.01337) [Jump to citation B22](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B22)

- Nieto, O. and Bello, J. P. (2016). Systematic exploration of computational music structure research. In International Society for Music Information Retrieval Conference (ISMIR), pages 547–553. [Jump to citation B23](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B23)

- Nieto, O., Mysore, G. J., Wang, C.-I., Smith, J. B., Schluter, J., Grill, T., and McFee, B. (2020). Audiobased music structure analysis: Current trends, open challenges, and applications. _Transactions of the International Society for Music Information Retrieval_, 3(1). DOI: [https://doi.org/10.5334/tismir.78](https://doi.org/10.5334/tismir.78) [Jump to citation B24](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B24)

- Ong, B. S. and Herrera, P. (2005). Semantic segmentation of music audio. In Proceedings of the International Computer Music Conference, page 61. [Jump to citation B25](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B25)

- Oyama, T., Ishizuka, R., and Yoshii, K. (2021). Phaseaware joint beat and downbeat estimation based on periodicity of metrical structure. In International Society for Music Information Retrieval Conference (ISMIR), pages 493–499. [Jump to citation B26](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B26)

- Paulus, J., Müller, M., and Klapuri, A. (2010). State of the art report: Audio-based music structure analysis. In International Society for Music Information Retrieval Conference (ISMIR), pages 625–636. [Jump to citation B27](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B27)

- Raffel, C., McFee, B., Humphrey, E. J., Salamon, J., Nieto, O., Liang, D., and Ellis, D. P. W. (2014). mir\_eval: A transparent implementation of common MIR metrics. In International Society for Music Information Retrieval Conference (ISMIR), pages 367–372. [Jump to citation B28](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B28)

- Salamon, J., Nieto, O., and Bryan, N. J. (2021). Deep embeddings and section fusion improve music segmentation. _IEEE Signal Processing Letters_, 24(3):279–283. DOI: [https://doi.org/10.1109/LSP.2017.2657381](https://doi.org/10.1109/LSP.2017.2657381) [Jump to citation B29](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B29)

- Sargent, G., Bimbot, F., and Vincent, E. (2016). Estimating the structural segmentation of popular music pieces under regularity constraints. _IEEE/ACM Transactions on Audio, Speech, and Language Processing_, 25(2):344–358. DOI: [https://doi.org/10.1109/TASLP.2016.2635031](https://doi.org/10.1109/TASLP.2016.2635031) [Jump to citation B30](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B30)

- Serrà, J., Müller, M., Grosche, P., and Arcos, J. L. (2014). Unsupervised music structure annotation by time series structure features and segment similarity. _IEEE Transactions on Multimedia_, 16(5):1229–1240. DOI: [https://doi.org/10.1109/TMM.2014.2310701](https://doi.org/10.1109/TMM.2014.2310701) [Jump to citation B31](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B31)

- Shiu, Y., Jeong, H., and Kuo, C.-C. J. (2006). Similarity matrix processing for music structure analysis. In _Proceedings of the 1st ACM Workshop on Audio and Music Computing Multimedia_, pages 69–76. DOI: [https://doi.org/10.1145/1178723.1178734](https://doi.org/10.1145/1178723.1178734) [Jump to citation B32](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B32)

- Smith, J. B., Burgoyne, J. A., Fujinaga, I., De Roure, D., and Downie, J. S. (2011). Design and creation of a large-scale database of structural annotations. In International Society for Music Information Retrieval Conference (ISMIR), pages 555–560. [Jump to citation B33](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B33)

- Turnbull, D., Lanckriet, G. R., Pampalk, E., and Goto, M. (2007). A supervised approach for detecting boundaries in music using difference features and boosting. In International Conference on Music Information Retrieval (ISMIR), pages 51–54. [Jump to citation B34](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B34)

- Ullrich, K., Schluter, J., and Grill, T. (2014). Boundary detection in music structure analysis using convolutional neural networks. In International Society for Music Information Retrieval Conference (ISMIR), pages 417–422. [Jump to citation B35](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B35)

- Wang, J.-C., Smith, J. B., Lu, W.-T., and Song, X. (2021). Supervised metric learning for music structure features. In International Society for Music Information Retrieval Conference (ISMIR), pages 730–737. [Jump to citation B36](https://transactions.ismir.net/articles/10.5334/tismir.167#main-text-B36)