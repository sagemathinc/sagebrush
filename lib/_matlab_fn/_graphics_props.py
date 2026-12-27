"""The properties each graphics object has, by the names on its properties page of MATLAB's documentation (R2026b): isprop's
answers, also for the properties lib/_matlab_plot.py doesn't model."""

# (on every object but those that list what they lack after a "-")
COMMON = ("Visible ContextMenu Selected SelectionHighlight ButtonDownFcn CreateFcn DeleteFcn Interruptible BusyAction"
          " PickableParts HitTest BeingDeleted Parent Children HandleVisibility Type Tag UserData").split()

_LISTS = {
    "Root":
        "MonitorPositions PointerLocation ScreenDepth ScreenPixelsPerInch ScreenSize FixedWidthFontName Units"
        " CallbackObject CurrentFigure ShowHiddenHandles -Visible -ContextMenu -Selected -SelectionHighlight"
        " -ButtonDownFcn -CreateFcn -DeleteFcn -Interruptible -BusyAction -PickableParts -HitTest -BeingDeleted",
    "Figure":
        "Color WindowStyle WindowState MenuBar ToolBar DockControls Theme ThemeMode Position Units InnerPosition"
        " OuterPosition Resize AutoResizeChildren Colormap Alphamap NextPlot PaperPosition PaperPositionMode PaperSize"
        " PaperUnits PaperOrientation PaperType Pointer PointerShapeCData PointerShapeHotSpot CurrentAxes"
        " CurrentObject CurrentPoint CurrentCharacter SelectionType Scrollable ThemeChangedFcn KeyPressFcn"
        " KeyReleaseFcn CloseRequestFcn SizeChangedFcn WindowButtonDownFcn WindowButtonMotionFcn WindowButtonUpFcn"
        " WindowKeyPressFcn WindowKeyReleaseFcn WindowScrollWheelFcn Name Icon Number NumberTitle IntegerHandle"
        " FileName -Selected -SelectionHighlight -PickableParts",
    "Axes":
        "FontName FontWeight FontSize FontSizeMode FontAngle LabelFontSizeMultiplier TitleFontSizeMultiplier"
        " TitleFontWeight SubtitleFontWeight FontUnits XTick YTick ZTick XTickMode YTickMode ZTickMode XTickLabel"
        " YTickLabel ZTickLabel XTickLabelMode YTickLabelMode ZTickLabelMode TickLabelInterpreter XTickLabelRotation"
        " YTickLabelRotation ZTickLabelRotation XTickLabelRotationMode YTickLabelRotationMode ZTickLabelRotationMode"
        " XMinorTick YMinorTick ZMinorTick TickDir TickDirMode TickLength XLim YLim ZLim XLimMode YLimMode ZLimMode"
        " XLimitMethod YLimitMethod ZLimitMethod XAxis YAxis ZAxis XAxisLocation YAxisLocation XColor YColor ZColor"
        " XColorMode YColorMode ZColorMode XDir YDir ZDir XScale YScale ZScale XGrid YGrid ZGrid Layer GridLineStyle"
        " GridLineWidth GridLineWidthMode GridColor GridColorMode GridAlpha GridAlphaMode XMinorGrid YMinorGrid"
        " ZMinorGrid MinorGridLineStyle MinorGridLineWidth MinorGridLineWidthMode MinorGridColor MinorGridColorMode"
        " MinorGridAlpha MinorGridAlphaMode Title Subtitle TitleHorizontalAlignment XLabel YLabel ZLabel Legend"
        " ColorOrder LineStyleOrder LineStyleCyclingMethod NextSeriesIndex NextPlot SortMethod ColorOrderIndex"
        " LineStyleOrderIndex Colormap ColorScale CLim CLimMode Alphamap AlphaScale ALim ALimMode Color LineWidth Box"
        " BoxStyle Clipping ClippingStyle AmbientLightColor OuterPosition InnerPosition Position TightInset"
        " PositionConstraint Units DataAspectRatio DataAspectRatioMode PlotBoxAspectRatio PlotBoxAspectRatioMode"
        " Layout View Projection CameraPosition CameraPositionMode CameraTarget CameraTargetMode CameraUpVector"
        " CameraUpVectorMode CameraViewAngle CameraViewAngleMode InteractionOptions Toolbar ToolbarLocation"
        " ToolbarLocationMode Interactions CurrentPoint",
    "Text":
        "String Color ColorMode Interpreter SeriesIndex FontName FontSize FontWeight FontAngle FontUnits Rotation"
        " EdgeColor BackgroundColor LineStyle LineWidth Margin Clipping Position Extent Units HorizontalAlignment"
        " VerticalAlignment AffectAutoLimits Editing Interactions",
    "Line":
        "Color ColorMode LineStyle LineStyleMode LineWidth SeriesIndex LineJoin AlignVertexCenters Marker MarkerMode"
        " MarkerIndices MarkerSize MarkerEdgeColor MarkerFaceColor XData XDataMode XDataSource YData YDataMode"
        " YDataSource ZData ZDataMode ZDataSource AffectAutoLimits ThetaData ThetaDataMode ThetaDataSource RData"
        " RDataMode RDataSource LatitudeData LatitudeDataMode LatitudeDataSource LongitudeData LongitudeDataMode"
        " LongitudeDataSource SourceTable XVariable YVariable ZVariable RVariable ThetaVariable LatitudeVariable"
        " LongitudeVariable DisplayName Annotation DataTipTemplate Clipping",
    "Stair":
        "Color ColorMode LineStyle LineStyleMode LineWidth SeriesIndex Marker MarkerMode MarkerSize MarkerEdgeColor"
        " MarkerFaceColor XData XDataMode XDataSource YData YDataMode YDataSource SourceTable XVariable YVariable"
        " DisplayName Annotation DataTipTemplate Clipping",
    "Stem":
        "Color ColorMode LineStyle LineStyleMode LineWidth SeriesIndex Marker MarkerMode MarkerSize MarkerEdgeColor"
        " MarkerFaceColor BaseValue ShowBaseLine BaseLine XData XDataMode XDataSource YData YDataMode YDataSource"
        " ZData ZDataMode ZDataSource SourceTable XVariable YVariable ZVariable DisplayName Annotation DataTipTemplate"
        " Clipping",
    "Baseline":
        "Color LineStyle LineWidth BaseValue -ContextMenu -Selected -SelectionHighlight -ButtonDownFcn -CreateFcn"
        " -DeleteFcn -Interruptible -BusyAction -PickableParts -HitTest -BeingDeleted -HandleVisibility -Type -Tag"
        " -UserData",
    "ErrorBar":
        "Color ColorMode LineStyle LineStyleMode LineWidth SeriesIndex CapSize AlignVertexCenters Marker MarkerMode"
        " MarkerSize MarkerEdgeColor MarkerFaceColor XData XDataMode XDataSource YData YDataSource YNegativeDelta"
        " YNegativeDeltaSource YPositiveDelta YPositiveDeltaSource XNegativeDelta XNegativeDeltaSource XPositiveDelta"
        " XPositiveDeltaSource LData LDataSource UData UDataSource DisplayName Annotation DataTipTemplate Clipping",
    "Area":
        "FaceColor FaceColorMode EdgeColor FaceAlpha EdgeAlpha LineStyle LineWidth SeriesIndex AlignVertexCenters"
        " BaseValue ShowBaseLine BaseLine XData XDataMode XDataSource YData YDataMode YDataSource SourceTable"
        " XVariable YVariable DisplayName Annotation DataTipTemplate Clipping",
    "Patch":
        "FaceColor EdgeColor CData CDataMode SeriesIndex FaceVertexCData FaceVertexCDataMode CDataMapping FaceAlpha"
        " EdgeAlpha FaceVertexAlphaData AlphaDataMapping LineStyle LineWidth LineJoin AlignVertexCenters Marker"
        " MarkerSize MarkerEdgeColor MarkerFaceColor Faces Vertices XData YData ZData ThetaData RData VertexNormals"
        " VertexNormalsMode FaceNormals FaceNormalsMode FaceLighting BackFaceLighting EdgeLighting AmbientStrength"
        " DiffuseStrength SpecularStrength SpecularExponent SpecularColorReflectance DisplayName Annotation"
        " DataTipTemplate Clipping",
    "Light":
        "Color Style Position",
    "Scatter":
        "Marker LineWidth MarkerEdgeColor MarkerFaceColor MarkerEdgeAlpha MarkerFaceAlpha AlphaData AlphaDataMode"
        " AlphaDataMapping CData CDataMode CDataSource SeriesIndex SizeData SizeDataMode SizeDataSource XData"
        " XDataMode XDataSource YData YDataMode YDataSource ZData ZDataMode ZDataSource XJitter XJitterWidth"
        " XJitterDirection YJitter YJitterWidth YJitterDirection ZJitter ZJitterWidth ZJitterDirection RData RDataMode"
        " RDataSource ThetaData ThetaDataMode ThetaDataSource LatitudeData LatitudeDataMode LatitudeDataSource"
        " LongitudeData LongitudeDataMode LongitudeDataSource SourceTable XVariable YVariable ZVariable RVariable"
        " ThetaVariable LatitudeVariable LongitudeVariable SizeVariable ColorVariable AlphaVariable DisplayName"
        " Annotation DataTipTemplate Clipping",
    "Bar":
        "FaceColor FaceColorMode EdgeColor FaceAlpha EdgeAlpha LineStyle LineWidth SeriesIndex Labels LabelsMode"
        " LabelLocation LabelLocationMode LabelColor LabelColorMode FontName FontSize FontWeight FontAngle Interpreter"
        " BarLayout BarWidth GroupWidth GroupWidthMode Horizontal BaseValue ShowBaseLine BaseLine CData CDataMode"
        " XData XDataMode XDataSource YData YDataMode YDataSource XEndPoints YEndPoints SourceTable XVariable"
        " YVariable ColorVariable LabelsVariable DisplayName Annotation DataTipTemplate Clipping",
    "Histogram":
        "NumBins BinWidth BinEdges BinLimits BinLimitsMode BinMethod Categories DisplayOrder NumDisplayBins"
        " ShowOthers Data Values Normalization BinCounts BinCountsMode SourceTable DataVariable DisplayStyle"
        " Orientation BarWidth FaceColor EdgeColor FaceAlpha EdgeAlpha LineStyle LineWidth SeriesIndex DisplayName"
        " Annotation DataTipTemplate",
    "Histogram2":
        "NumBins BinWidth XBinEdges YBinEdges XBinLimits XBinLimitsMode YBinLimits YBinLimitsMode BinMethod"
        " ShowEmptyBins Data Values Normalization BinCounts BinCountsMode DisplayStyle FaceColor EdgeColor FaceAlpha"
        " EdgeAlpha FaceLighting LineStyle LineWidth SeriesIndex DisplayName Annotation DataTipTemplate",
    "Image":
        "CData CDataMapping AlphaData AlphaDataMapping Interpolation MaxRenderedResolution XData YData"
        " DataTipTemplate Clipping",
    "Contour":
        "LevelList LevelListMode LevelStep LevelStepMode ZLocation FaceColor FaceAlpha EdgeColor EdgeAlpha LineStyle"
        " LineWidth ShowText LabelColor LabelSpacing LabelFormat TextStep TextStepMode TextList TextListMode"
        " ContourMatrix XData XDataMode XDataSource YData YDataMode YDataSource ZData ZDataSource DisplayName"
        " Annotation DataTipTemplate Clipping",
    "Surface":
        "FaceColor FaceAlpha FaceLighting BackFaceLighting MeshStyle EdgeColor EdgeAlpha LineStyle LineWidth"
        " AlignVertexCenters EdgeLighting Marker MarkerSize MarkerEdgeColor MarkerFaceColor XData XDataMode"
        " XDataSource YData YDataMode YDataSource ZData ZDataSource ThetaData RData CData CDataMode CDataSource"
        " CDataMapping AlphaData AlphaDataMapping VertexNormals VertexNormalsMode FaceNormals FaceNormalsMode"
        " AmbientStrength DiffuseStrength SpecularStrength SpecularExponent SpecularColorReflectance DisplayName"
        " Annotation DataTipTemplate Clipping",
    "PrimitiveSurface":
        "FaceColor FaceAlpha FaceLighting BackFaceLighting MeshStyle EdgeColor EdgeAlpha LineStyle LineWidth"
        " AlignVertexCenters EdgeLighting Marker MarkerSize MarkerEdgeColor MarkerFaceColor XData XDataMode YData"
        " YDataMode ZData ThetaData RData CData CDataMode CDataMapping AlphaData AlphaDataMapping VertexNormals"
        " VertexNormalsMode FaceNormals FaceNormalsMode AmbientStrength DiffuseStrength SpecularStrength"
        " SpecularExponent SpecularColorReflectance DisplayName Annotation DataTipTemplate Clipping",
    "Legend":
        "Location Orientation NumColumns NumColumnsMode Direction DirectionMode IconColumnWidth IconColumnWidthMode"
        " Position Units Layout AutoUpdate String Title Interpreter FontName FontSize FontWeight FontAngle TextColor"
        " Color EdgeColor BackgroundAlpha Box LineWidth ItemHitFcn",
    "Colorbar":
        "Ticks TicksMode TickLabels TickLabelsMode TickLabelInterpreter Limits LimitsMode Label Direction TickLength"
        " TickDirection FontName FontSize FontAngle FontWeight Location AxisLocation AxisLocationMode Position Units"
        " Layout Color Box LineWidth",
    "Quiver":
        "Alignment ShowArrowHead MaxHeadSize ScaleFactor AutoScaleFactor AutoScale AlignVertexCenters Color ColorMode"
        " LineStyle LineStyleMode LineWidth SeriesIndex Marker MarkerMode MarkerSize MarkerEdgeColor MarkerFaceColor"
        " UData UDataSource VData VDataSource WData WDataSource XData XDataMode XDataSource YData YDataMode"
        " YDataSource ZData ZDataSource DisplayName Annotation DataTipTemplate Clipping",
    "ConstantLine":
        "Value InterceptAxis Layer Label LabelHorizontalAlignment LabelVerticalAlignment LabelOrientation Interpreter"
        " LabelColor LabelColorMode Color ColorMode LineStyle LineStyleMode LineWidth Alpha SeriesIndex FontName"
        " FontSize FontWeight FontAngle DisplayName Annotation",
    "TiledLayout":
        "GridSize TileArrangement TileSpacing Padding TileIndexing Title Subtitle XLabel YLabel OuterPosition"
        " InnerPosition Position PositionConstraint Units Layout Toolbar GridSizeChangedFcn -ContextMenu -Selected"
        " -SelectionHighlight -ButtonDownFcn -PickableParts -HitTest",
}


def documented(cls):
    """the property names on the page of a class of lib/_matlab_plot.py (or of the nearest class above it), or None"""
    for c in cls.__mro__:
        if c.__name__ in _LISTS:
            words = _LISTS[c.__name__].split()
            lacks = {w[1:] for w in words if w[0] == "-"}
            return [w for w in words if w[0] != "-"] + [w for w in COMMON if w not in lacks]
    return None
